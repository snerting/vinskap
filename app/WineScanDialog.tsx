"use client";

/* eslint-disable @next/next/no-img-element -- previews are local object URLs and private authenticated image routes */

import type { IScannerControls } from "@zxing/browser";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  ImagePlus,
  Keyboard,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wine as WineIcon,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  MAX_LABEL_IMAGES,
  prepareLabelImage,
  type ImageQualityIssue,
  type LabelImageType,
} from "@/lib/image-quality";
import type { WineCandidate, WineIdentification } from "@/lib/wine-identification";
import PurchaseFields, {
  defaultPurchaseDetails,
  purchaseDetailsError,
  type PurchaseDetails,
} from "./PurchaseFields";

type ScanWine = { vintageId: string };
type KnownLookup = {
  kind: "known";
  product: {
    id: string;
    barcode: string;
    name: string;
    producer: string | null;
    wineType: string;
    country: string | null;
    region: string | null;
    grapes: string[];
    imageUrl: string | null;
    dataSource: string;
    sourceUrl: string | null;
  };
  vintages: Array<{ vintageId: string; vintage: string; drinkStart: string | null; drinkEnd: string | null; availableCount: number }>;
};
type ProductSuggestion = {
  barcode: string;
  name: string;
  producer: string;
  wineType: string;
  country: string;
  region: string;
  grapes: string[];
  imageUrl: string | null;
  source: string;
  sourceLabel: string;
  sourceUrl: string | null;
};
type LookupResponse = KnownLookup | {
  kind: "suggestion";
  lookup: { kind: "found"; product: ProductSuggestion } | { kind: "not_found" | "unavailable"; message: string };
  cached: boolean;
} | {
  kind: "identification";
  runId: string;
  identification: WineIdentification;
  cached: true;
  model: string | null;
  usedFallback: boolean;
};

type UploadedImage = { id: string; url: string; labelType: LabelImageType; sizeBytes: number; mimeType: string; sha256: string };
type CapturedImage = {
  localId: string;
  labelType: LabelImageType;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  issues: ImageQualityIssue[];
  warningsAccepted: boolean;
  uploaded?: UploadedImage;
};

type WineForm = PurchaseDetails & {
  name: string;
  producer: string;
  wineType: string;
  country: string;
  region: string;
  grapes: string;
  vintage: string;
  count: number;
  drinkStart: string;
  drinkEnd: string;
};

type Props = {
  cellarId: string;
  wines: ScanWine[];
  action: <T>(payload: Record<string, unknown>) => Promise<T>;
  refresh: (quiet?: boolean) => Promise<void>;
  onClose: () => void;
  onOpenWine: (vintageId: string) => void;
  onDrink: (vintageId: string) => void | Promise<void>;
};

const wineTypeCopy: Record<string, string> = {
  red: "Rødvin",
  white: "Hvitvin",
  rose: "Rosévin",
  sparkling: "Musserende",
  dessert: "Dessertvin",
  fortified: "Sterkvin",
  other: "Annen vin",
};

const confidenceCopy = {
  high: { label: "Godt treff", className: "high", description: "Navn og detaljer ser ut til å stemme godt." },
  medium: { label: "Mulig treff", className: "medium", description: "Det meste ser riktig ut, men sjekk detaljene." },
  low: { label: "Usikkert treff", className: "low", description: "Vi er usikre på noen opplysninger. Sjekk nøye." },
};

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Noe gikk galt. Prøv igjen.");
  return payload;
}

function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [onClose]);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal-card scan-modal label-scan-modal" role="dialog" aria-modal="true" aria-label="Skann eller legg til vin">
        <header className="modal-header">
          <h2>Skann vin</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Lukk"><X aria-hidden="true" /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

function ScanProgress({ active }: { active: "barcode" | "front" | "back" | "analysis" | "confirm" }) {
  const steps = [
    ["barcode", "Strekkode"],
    ["front", "Front"],
    ["back", "Bakside"],
    ["analysis", "Finn vin"],
    ["confirm", "Sjekk"],
  ] as const;
  const activeIndex = steps.findIndex(([id]) => id === active);
  return (
    <ol className="scan-progress" aria-label="Fremdrift">
      {steps.map(([id, label], index) => (
        <li key={id} className={index < activeIndex ? "done" : index === activeIndex ? "active" : ""} aria-current={id === active ? "step" : undefined}>
          <span>{index < activeIndex ? <Check aria-hidden="true" /> : index + 1}</span><small>{label}</small>
        </li>
      ))}
    </ol>
  );
}

function emptyForm(): WineForm {
  return {
    name: "",
    producer: "",
    wineType: "red",
    country: "",
    region: "",
    grapes: "",
    vintage: String(new Date().getFullYear()),
    count: 1,
    drinkStart: "",
    drinkEnd: "",
    ...defaultPurchaseDetails(),
  };
}

function candidateWineType(value: string | null): string {
  const text = value?.toLowerCase() ?? "";
  if (/spark|champ|cava|prosecco|musser/.test(text)) return "sparkling";
  if (/ros/.test(text)) return "rose";
  if (/white|hvit|blanc|bianco/.test(text)) return "white";
  if (/dessert|sweet|søt/.test(text)) return "dessert";
  if (/fortified|port|sherry|sterk/.test(text)) return "fortified";
  if (/red|rød|rouge|rosso/.test(text)) return "red";
  return "other";
}

function formFromCandidate(candidate: WineCandidate): WineForm {
  return {
    name: candidate.name ?? "",
    producer: candidate.producer ?? "",
    wineType: candidateWineType(candidate.wineType),
    country: candidate.country ?? "",
    region: candidate.region ?? candidate.appellation ?? "",
    grapes: candidate.grapes.join(", "),
    vintage: candidate.vintageYear ? String(candidate.vintageYear) : "Ukjent",
    count: 1,
    drinkStart: candidate.drinkFromYear ? `${candidate.drinkFromYear}-01` : "",
    drinkEnd: candidate.drinkToYear ? `${candidate.drinkToYear}-12` : "",
    ...defaultPurchaseDetails(),
  };
}

function formFromProduct(product: ProductSuggestion): WineForm {
  return { ...emptyForm(), name: product.name, producer: product.producer, wineType: product.wineType, country: product.country, region: product.region, grapes: product.grapes.join(", ") };
}

function identificationFields(form: WineForm): string {
  return JSON.stringify({
    name: form.name,
    producer: form.producer,
    wineType: form.wineType,
    country: form.country,
    region: form.region,
    grapes: form.grapes,
    vintage: form.vintage,
    drinkStart: form.drinkStart,
    drinkEnd: form.drinkEnd,
  });
}

function labelName(type: LabelImageType): string {
  return type === "front" ? "Frontetikett" : type === "back" ? "Baketikett" : "Ekstra etikett";
}

export default function WineScanDialog({ cellarId, wines, action, refresh, onClose, onOpenWine, onDrink }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const capturedRef = useRef<CapturedImage[]>([]);
  const [mode, setMode] = useState<"camera" | "manual" | "lookup" | "known" | "labels" | "analysis" | "candidates" | "form" | "error">("camera");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [known, setKnown] = useState<KnownLookup | null>(null);
  const [selectedVintage, setSelectedVintage] = useState("");
  const [productSuggestion, setProductSuggestion] = useState<ProductSuggestion | null>(null);
  const [captured, setCaptured] = useState<CapturedImage[]>([]);
  const [preparingType, setPreparingType] = useState<LabelImageType | null>(null);
  const [identification, setIdentification] = useState<WineIdentification | null>(null);
  const [runId, setRunId] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState<WineCandidate | null>(null);
  const [form, setForm] = useState<WineForm>(emptyForm);
  const [candidateBaseline, setCandidateBaseline] = useState<WineForm | null>(null);
  const [knownPurchase, setKnownPurchase] = useState<PurchaseDetails>(defaultPurchaseDetails);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stopCamera = useCallback(() => { controlsRef.current?.stop(); controlsRef.current = null; }, []);
  const close = useCallback(() => { stopCamera(); onClose(); }, [onClose, stopCamera]);
  useEffect(() => { capturedRef.current = captured; }, [captured]);
  useEffect(() => () => {
    stopCamera();
    capturedRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
  }, [stopCamera]);

  const showIdentification = useCallback((nextRunId: string, next: WineIdentification) => {
    setRunId(nextRunId);
    setIdentification(next);
    setMessage("");
    if (next.status === "insufficient_image") {
      setMessage("Bildene var ikke tydelige nok. Ta dem på nytt i godt lys, og få med hele etiketten.");
      setMode("labels");
    } else {
      setMode("candidates");
    }
  }, []);

  const lookup = useCallback(async (barcode: string) => {
    stopCamera();
    setMode("lookup");
    setCode(barcode);
    try {
      const result = await parseResponse<LookupResponse>(await fetch(`/api/lookup/${encodeURIComponent(barcode)}?cellar=${encodeURIComponent(cellarId)}`, { cache: "no-store" }));
      if (result.kind === "known") {
        setKnown(result);
        setSelectedVintage(result.vintages[0]?.vintageId ?? "");
        setKnownPurchase(defaultPurchaseDetails());
        setPurchaseError(null);
        setMode("known");
      } else if (result.kind === "identification") {
        showIdentification(result.runId, result.identification);
      } else {
        if (result.lookup.kind === "found") {
          const suggestion = result.lookup.product;
          setProductSuggestion(suggestion);
          setMessage("Vi fant noen opplysninger fra strekkoden. Ta bilder av etiketten for å finne riktig vin og årgang.");
        } else {
          setProductSuggestion(null);
          setMessage(result.lookup.message);
        }
        setMode("labels");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Strekkoden kunne ikke slås opp.");
      setMode("error");
    }
  }, [cellarId, showIdentification, stopCamera]);

  useEffect(() => {
    if (mode !== "camera" || !videoRef.current) return;
    let cancelled = false;
    void import("@zxing/browser").then(({ BrowserMultiFormatReader }) => {
      const reader = new BrowserMultiFormatReader();
      return reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, videoRef.current!, (result) => {
        if (result && !cancelled) void lookup(result.getText());
      });
    }).then((controls) => {
      if (cancelled) controls.stop(); else controlsRef.current = controls;
    }).catch(() => {
      if (!cancelled) {
        setMessage("Kameraet kunne ikke åpnes. Skriv inn strekkoden eller registrer manuelt.");
        setMode("error");
      }
    });
    return () => { cancelled = true; stopCamera(); };
  }, [lookup, mode, stopCamera]);

  const manualSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim()) void lookup(code.trim());
  };

  const addKnown = async () => {
    if (!known) return;
    const selected = known.vintages.find((vintage) => vintage.vintageId === selectedVintage);
    if (!selected) return;
    const validationError = purchaseDetailsError(knownPurchase);
    if (validationError) {
      setPurchaseError(validationError);
      return;
    }
    setBusy(true);
    try {
      await action({ action: "addWine", ...known.product, vintage: selected.vintage, count: 1, ...knownPurchase });
      await refresh(true);
      close();
    } finally { setBusy(false); }
  };

  const captureImage = async (type: LabelImageType, file: File | undefined) => {
    if (!file) return;
    setPreparingType(type);
    setMessage("");
    try {
      const prepared = await prepareLabelImage(file);
      const next: CapturedImage = {
        localId: crypto.randomUUID(),
        labelType: type,
        blob: prepared.blob,
        previewUrl: URL.createObjectURL(prepared.blob),
        width: prepared.width,
        height: prepared.height,
        issues: prepared.issues,
        warningsAccepted: prepared.issues.length === 0,
      };
      setCaptured((current) => {
        const replaced = type === "extra" ? current : current.filter((image) => image.labelType !== type);
        current.filter((image) => image.labelType === type && type !== "extra").forEach((image) => {
          URL.revokeObjectURL(image.previewUrl);
          if (image.uploaded) void fetch(`/api/label-images/${encodeURIComponent(image.uploaded.id)}`, { method: "DELETE" }).catch(() => undefined);
        });
        return [...replaced, next];
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bildet kunne ikke kontrolleres.");
    } finally { setPreparingType(null); }
  };

  const removeImage = (localId: string) => {
    setCaptured((current) => {
      const removed = current.find((image) => image.localId === localId);
      if (removed) {
        URL.revokeObjectURL(removed.previewUrl);
        if (removed.uploaded) void fetch(`/api/label-images/${encodeURIComponent(removed.uploaded.id)}`, { method: "DELETE" }).catch(() => undefined);
      }
      return current.filter((image) => image.localId !== localId);
    });
  };

  const acceptWarnings = (localId: string) => setCaptured((current) => current.map((image) => image.localId === localId ? { ...image, warningsAccepted: true } : image));

  const uploadImage = async (image: CapturedImage): Promise<UploadedImage> => {
    if (image.uploaded) return image.uploaded;
    const body = new FormData();
    body.set("cellarId", cellarId);
    body.set("barcode", code);
    body.set("labelType", image.labelType);
    body.set("width", String(image.width));
    body.set("height", String(image.height));
    body.set("image", image.blob, `${image.labelType}.jpg`);
    return parseResponse<UploadedImage>(await fetch("/api/label-images", { method: "POST", body }));
  };

  const analyze = async () => {
    setBusy(true);
    setMode("analysis");
    setMessage("");
    try {
      const imagesToUpload = captured;
      const uploaded = await Promise.all(imagesToUpload.map(uploadImage));
      setCaptured((current) => current.map((image) => {
        const index = imagesToUpload.findIndex((source) => source.localId === image.localId);
        return index >= 0 ? { ...image, uploaded: uploaded[index] } : image;
      }));
      const result = await parseResponse<{ runId: string; identification: WineIdentification; cached: boolean }>(await fetch("/api/wine-identification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cellarId, barcode: code, imageIds: uploaded.map((image) => image.id) }),
      }));
      showIdentification(result.runId, result.identification);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vi klarte ikke å finne vinen. Prøv igjen eller registrer manuelt.");
      setMode("labels");
    } finally { setBusy(false); }
  };

  const chooseCandidate = (candidate: WineCandidate) => {
    const next = formFromCandidate(candidate);
    setSelectedCandidate(candidate);
    setForm(next);
    setCandidateBaseline(next);
    setPurchaseError(null);
    setMode("form");
  };

  const openManual = () => {
    const next = productSuggestion ? formFromProduct(productSuggestion) : emptyForm();
    setSelectedCandidate(null);
    setCandidateBaseline(null);
    setForm(next);
    setPurchaseError(null);
    setMode("form");
  };

  const saveWine = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = purchaseDetailsError(form);
    if (validationError) {
      setPurchaseError(validationError);
      return;
    }
    setBusy(true);
    try {
      const source = selectedCandidate && identification
        ? identification.sources.find((item) => selectedCandidate.fieldClaims.some((claim) => claim.sourceIds.includes(item.sourceId))) ?? identification.sources[0]
        : null;
      await action({
        action: "addWine",
        barcode: code,
        ...form,
        dataSource: selectedCandidate ? "openai_label" : productSuggestion?.source ?? "manual",
        sourceUrl: source?.url ?? productSuggestion?.sourceUrl ?? null,
        imageUrl: captured.find((image) => image.labelType === "front")?.uploaded?.url ?? productSuggestion?.imageUrl ?? null,
        identificationRunId: selectedCandidate ? runId : undefined,
        identificationCandidateId: selectedCandidate?.candidateId,
        candidateEdited: candidateBaseline ? identificationFields(form) !== identificationFields(candidateBaseline) : false,
      });
      await refresh(true);
      close();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vinen kunne ikke lagres.");
    } finally { setBusy(false); }
  };

  const front = captured.find((image) => image.labelType === "front");
  const back = captured.find((image) => image.labelType === "back");
  const qualityReady = Boolean(front && back && captured.every((image) =>
    !image.issues.some((issue) => issue.severity === "error") && (image.issues.length === 0 || image.warningsAccepted),
  ));
  const selectedKnown = known?.vintages.find((vintage) => vintage.vintageId === selectedVintage);
  const selectedKnownWine = selectedKnown ? wines.find((wine) => wine.vintageId === selectedKnown.vintageId) : null;

  const codeReadout = code ? <div className="source-note scan-code-readout"><ScanLine aria-hidden="true" /><span><small>Skannet strekkode</small><b>{code}</b></span></div> : null;

  return (
    <Modal onClose={close}>
      {mode === "camera" && <><ScanProgress active="barcode" /><div className="camera-view"><video ref={videoRef} muted playsInline aria-label="Kamerabilde for strekkodeskanning" /><div className="scan-frame"><span /><span /><span /><span /></div><div className="camera-copy"><b>Hold strekkoden innenfor rammen</b><small>Vi ber om etikettbilder etterpå.</small></div><button className="camera-manual" type="button" onClick={() => { stopCamera(); setMode("manual"); }}><Keyboard /> Skriv inn koden</button></div></>}

      {mode === "manual" && <><ScanProgress active="barcode" /><form className="scan-step" onSubmit={manualSubmit}><button className="back-button" type="button" onClick={() => setMode("camera")}><ArrowLeft /> Tilbake til kamera</button><div className="step-icon"><Keyboard /></div><span className="eyebrow">Skriv inn strekkoden</span><h3>Skriv inn nummeret under strekkoden</h3><p>Du finner nummeret rett under de svarte strekene.</p><label>Strekkode<input inputMode="numeric" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} placeholder="7090057530011" /></label><button className="primary-button" disabled={!code}>Finn vinen <ChevronRight /></button></form></>}

      {mode === "lookup" && <><ScanProgress active="barcode" /><div className="scan-step scan-loading" role="status"><LoaderCircle className="spin" /><span className="eyebrow">Strekkode {code}</span><h3>Ser etter vinen</h3><p>Vi sjekker om vinen allerede finnes i vinskapet.</p></div></>}

      {mode === "error" && <><ScanProgress active="barcode" /><div className="scan-step"><div className="step-icon step-icon--warning"><AlertTriangle /></div><h3>Vi trenger en annen vei</h3><p>{message}</p>{codeReadout}<div className="button-row"><button className="secondary-button" type="button" onClick={() => setMode("camera")}><Camera /> Prøv kamera igjen</button><button className="primary-button" type="button" onClick={() => setMode("manual")}><Keyboard /> Skriv inn kode</button></div><button className="text-button manual-fallback" type="button" onClick={openManual}>Registrer vin manuelt</button></div></>}

      {mode === "known" && known && <><ScanProgress active="confirm" /><div className="scan-result">
        <div className="found-banner"><CircleCheck /><span><small>Finnes i vinskapet – velg årgang</small><b>{known.product.name}</b><em>{known.product.producer || "Produsent ikke oppgitt"}</em></span></div>
        {codeReadout}
        <fieldset className="vintage-picker"><legend>Velg riktig årgang</legend>{known.vintages.map((vintage) => <label key={vintage.vintageId} className={selectedVintage === vintage.vintageId ? "selected" : ""} aria-label={`Velg årgang ${vintage.vintage}`}><input type="radio" name="known-vintage" checked={selectedVintage === vintage.vintageId} onChange={() => setSelectedVintage(vintage.vintageId)} /><span><b>{vintage.vintage}</b><small>{vintage.availableCount} på lager · {vintage.drinkEnd ? `drikk innen ${vintage.drinkEnd.slice(0, 4)}` : "ukjent drikkeperiode"}</small></span></label>)}</fieldset>
        <PurchaseFields
          {...knownPurchase}
          compact
          error={purchaseError}
          onPurchaseDateChange={(purchaseDate) => { setKnownPurchase((current) => ({ ...current, purchaseDate })); setPurchaseError(null); }}
          onPurchasePriceChange={(purchasePrice) => { setKnownPurchase((current) => ({ ...current, purchasePrice })); setPurchaseError(null); }}
        />
        <div className="known-actions"><button className="secondary-button" type="button" disabled={busy || !selectedKnown} onClick={() => void addKnown()}><Plus /> Legg til flaske</button><button className="primary-button" type="button" disabled={busy || !selectedKnown?.availableCount || !selectedKnownWine} onClick={() => selectedKnown && void onDrink(selectedKnown.vintageId)}><WineIcon /> Drikk én</button><button className="text-button" type="button" disabled={!selectedKnownWine} onClick={() => selectedKnown && onOpenWine(selectedKnown.vintageId)}>Se detaljer</button></div>
        <div className="different-vintage"><b>Finner du ikke riktig årgang?</b><p>Ta bilder av etiketten, så hjelper vi deg videre.</p><button className="secondary-button" type="button" onClick={() => setMode("labels")}><Camera /> Ta etikettbilder</button></div>
      </div></>}

      {mode === "labels" && <><ScanProgress active={!front ? "front" : !back ? "back" : "analysis"} /><div className="label-capture"><header><span className="eyebrow">Etikettbilder</span><h3>Ta bilde av begge etikettene</h3><p>Hold flasken i godt lys, og få med hele etiketten.</p></header>{message && <div className="inline-alert" role="status"><AlertTriangle aria-hidden="true" /><span>{message}</span></div>}<div className="label-grid">{(["front", "back"] as const).map((type) => {
        const image = captured.find((item) => item.labelType === type);
        return <div className={`label-slot ${image ? "has-image" : ""}`} key={type}>{image ? <><img src={image.previewUrl} alt={`${labelName(type)} som skal brukes`} /><div className="label-slot__top"><span>{labelName(type)}</span><button type="button" onClick={() => removeImage(image.localId)} aria-label={`Fjern ${labelName(type).toLowerCase()}`}><Trash2 /></button></div><QualityFeedback image={image} onAccept={() => acceptWarnings(image.localId)} /><label className="retake-button" aria-label={`Ta ${labelName(type).toLowerCase()} på nytt`}><RotateCcw /> Ta på nytt<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => void captureImage(type, event.target.files?.[0])} /></label></> : <label className="capture-button" aria-label={`Ta ${labelName(type).toLowerCase()}`}><Camera /><b>{preparingType === type ? "Gjør bildet klart …" : `Ta ${labelName(type).toLowerCase()}`}</b><small>{type === "front" ? "Navn, produsent og årgang" : "Opplysninger på baksiden"}</small><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={preparingType !== null} onChange={(event) => void captureImage(type, event.target.files?.[0])} /></label>}</div>;
      })}</div><div className="extra-images">{captured.filter((image) => image.labelType === "extra").map((image, index) => <div className="extra-image" key={image.localId}><img src={image.previewUrl} alt={`Ekstra etikett ${index + 1}`} /><span>Ekstra {index + 1}</span><button type="button" onClick={() => removeImage(image.localId)} aria-label={`Fjern ekstra etikett ${index + 1}`}><Trash2 /></button><QualityFeedback image={image} onAccept={() => acceptWarnings(image.localId)} /></div>)}{captured.length < MAX_LABEL_IMAGES && <label className="add-extra" aria-label="Legg til ekstra etikett"><ImagePlus /><span><b>Legg til et ekstra bilde</b><small>Hvis noe er vanskelig å lese</small></span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={preparingType !== null} onChange={(event) => void captureImage("extra", event.target.files?.[0])} /></label>}</div><div className="label-actions"><button className="text-button" type="button" onClick={openManual}>Registrer manuelt</button><button className="primary-button" type="button" disabled={!qualityReady || busy} onClick={() => void analyze()}><Sparkles /> Finn vinen</button></div></div></>}

      {mode === "analysis" && <><ScanProgress active="analysis" /><div className="scan-step analysis-progress" role="status" aria-live="polite"><LoaderCircle className="spin" /><span className="eyebrow">Finner vinen</span><h3>Vi leser etikettene</h3><p>Dette tar vanligvis bare et øyeblikk.</p><ul><li><Check /> Bildene er klare</li><li><LoaderCircle className="spin" /> Finner vinopplysninger</li><li>Snart klart</li></ul></div></>}

      {mode === "candidates" && identification && <><ScanProgress active="confirm" /><div className="candidate-results"><header><span className="eyebrow">{identification.status === "ambiguous" ? "Flere forslag" : identification.candidates.length ? "Forslag" : "Ikke funnet"}</span><h3>{identification.candidates.length ? "Er dette riktig vin?" : "Vi klarte ikke å finne vinen"}</h3><p>{identification.candidates.length ? (identification.status === "ambiguous" ? "Velg det forslaget som stemmer best med flasken." : "Sjekk navn og årgang før du fortsetter.") : "Ta nye bilder eller registrer vinen manuelt."}</p></header>{(identification.warnings.length > 0 || identification.missingInformation.length > 0) && identification.candidates.length > 0 && <div className="inline-alert"><AlertTriangle /><span>Noen opplysninger mangler eller er usikre. Sjekk detaljene før du fortsetter.</span></div>}{identification.candidates.map((candidate) => <CandidateCard key={candidate.candidateId} candidate={candidate} identification={identification} onChoose={() => chooseCandidate(candidate)} />)}<div className="candidate-actions"><button className="secondary-button" type="button" onClick={() => setMode("labels")}><Camera /> Ta nye bilder</button><button className="text-button" type="button" onClick={openManual}>Registrer manuelt</button></div></div></>}

      {mode === "form" && <><ScanProgress active="confirm" /><form className="scan-form identification-form" onSubmit={saveWine}>
        <div className="identification-form__intro"><span className="eyebrow">{selectedCandidate || productSuggestion ? "Sjekk opplysningene" : "Legg til vin"}</span><h3>{selectedCandidate || productSuggestion ? "Stemmer dette?" : "Opplysninger om vinen"}</h3><p>{selectedCandidate || productSuggestion ? "Du kan endre det som ikke stemmer." : "Fyll inn det du vet. Du kan endre dette senere."}</p></div>
        {message && <div className="inline-alert"><AlertTriangle /><span>{message}</span></div>}
        <div className="form-grid">
          <label className="full-field">Navn på vinen<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
          <label>Produsent<input value={form.producer} onChange={(event) => setForm({ ...form, producer: event.target.value })} /></label>
          <label>Vintype<select value={form.wineType} onChange={(event) => setForm({ ...form, wineType: event.target.value })}>{Object.entries(wineTypeCopy).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Land<input value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} /></label>
          <label>Region<input value={form.region} onChange={(event) => setForm({ ...form, region: event.target.value })} /></label>
          <label className="full-field">Druer<input value={form.grapes} onChange={(event) => setForm({ ...form, grapes: event.target.value })} /></label>
          <label>Årgang<input inputMode="numeric" value={form.vintage} onChange={(event) => setForm({ ...form, vintage: event.target.value.replace(/[^\dA-Za-zæøåÆØÅ.]/g, "").slice(0, 7) })} /></label>
          <div className="quantity-field"><span className="field-label">Antall flasker</span><span className="inline-quantity"><button type="button" onClick={() => setForm({ ...form, count: Math.max(1, form.count - 1) })} aria-label="Reduser antall"><Minus /></button><b>{form.count}</b><button type="button" onClick={() => setForm({ ...form, count: Math.min(99, form.count + 1) })} aria-label="Øk antall"><Plus /></button></span></div>
          <PurchaseFields
            purchaseDate={form.purchaseDate}
            purchasePrice={form.purchasePrice}
            error={purchaseError}
            onPurchaseDateChange={(purchaseDate) => { setForm((current) => ({ ...current, purchaseDate })); setPurchaseError(null); }}
            onPurchasePriceChange={(purchasePrice) => { setForm((current) => ({ ...current, purchasePrice })); setPurchaseError(null); }}
          />
          {selectedCandidate && <><label>Drikk fra<input type="month" value={form.drinkStart} onChange={(event) => setForm({ ...form, drinkStart: event.target.value })} /></label><label>Drikk til<input type="month" value={form.drinkEnd} onChange={(event) => setForm({ ...form, drinkEnd: event.target.value })} /></label></>}
        </div>
        <button className="primary-button save-wine-button" disabled={busy || !form.name.trim()}>{busy ? <LoaderCircle className="spin" /> : <Check />} Legg til {form.count} {form.count === 1 ? "flaske" : "flasker"}</button>
      </form></>}
    </Modal>
  );
}

function QualityFeedback({ image, onAccept }: { image: CapturedImage; onAccept: () => void }) {
  if (image.issues.length === 0) return <div className="quality-ok"><ShieldCheck /> Bildet ser tydelig ut</div>;
  const blocks = image.issues.some((issue) => issue.severity === "error");
  return <div className={`quality-feedback ${blocks ? "quality-feedback--error" : ""}`}><ul>{image.issues.map((issue) => <li key={issue.code}><AlertTriangle /> {issue.message}</li>)}</ul>{!blocks && !image.warningsAccepted && <button type="button" onClick={onAccept}>Bruk bildet likevel</button>}{!blocks && image.warningsAccepted && <small>Vi prøver med dette bildet.</small>}</div>;
}

function CandidateCard({ candidate, identification, onChoose }: { candidate: WineCandidate; identification: WineIdentification; onChoose: () => void }) {
  const confidence = confidenceCopy[candidate.confidence];
  const sourceIds = new Set(candidate.fieldClaims.flatMap((claim) => claim.sourceIds));
  const sources = identification.sources.filter((source) => sourceIds.has(source.sourceId));
  return <article className="candidate-card"><div className="candidate-card__heading"><span className={`confidence-badge confidence-badge--${confidence.className}`}>{confidence.label}</span><small>{candidate.vintageYear ?? "Årgang ikke funnet"}</small><h4>{candidate.name || "Navn ikke funnet"}</h4><p>{candidate.producer || "Produsent ikke funnet"}</p></div><dl><div><dt>Område</dt><dd>{[candidate.country, candidate.region, candidate.appellation].filter(Boolean).join(" · ") || "Ikke funnet"}</dd></div><div><dt>Druer</dt><dd>{candidate.grapes.join(", ") || "Ikke funnet"}</dd></div><div><dt>Flaske</dt><dd>{[candidate.alcoholPercent != null ? `${candidate.alcoholPercent} %` : null, candidate.bottleSizeMl ? `${candidate.bottleSizeMl} ml` : null].filter(Boolean).join(" · ") || "Ikke funnet"}</dd></div><div><dt>Anbefalt periode</dt><dd>{candidate.drinkFromYear && candidate.drinkToYear ? `${candidate.drinkFromYear}–${candidate.drinkToYear}` : "Ikke funnet"}</dd></div></dl>{(sources.length > 0 || candidate.conflicts.length > 0) && <details className="candidate-more"><summary>Se mer om treffet</summary><p>{confidence.description}</p>{candidate.conflicts.length > 0 && <p>Noen opplysninger spriker. Kontroller spesielt navn og årgang.</p>}{sources.length > 0 && <div className="candidate-sources"><b>Kilder</b>{sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.sourceId}>{source.title}<ExternalLink /></a>)}</div>}</details>}<button className="primary-button" type="button" onClick={onChoose}>Bruk dette forslaget <ChevronRight /></button></article>;
}
