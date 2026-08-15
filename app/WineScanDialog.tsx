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
  Copy,
  ClipboardPaste,
  ExternalLink,
  ImagePlus,
  Keyboard,
  Link2,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  Tags,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Wine as WineIcon,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type FormEvent, type ReactNode } from "react";
import {
  MAX_LABEL_IMAGES,
  prepareLabelImage,
  type ImageQualityIssue,
  type LabelImageType,
} from "@/lib/image-quality";
import type { WineCandidate, WineIdentification } from "@/lib/wine-identification";
import { FOOD_PAIRING_OPTIONS, SERVING_STYLE_COPY } from "@/lib/wine-profile";
import { rankInventoryWineMatches } from "@/lib/inventory-wine-match";
import { normalizeTagQuery, orderTagsForPicker, tagNamesMatch } from "@/lib/tag-management";
import {
  extractVinmonopoletProductUrl,
  newestVintageVinmonopoletUrl,
  normalizeVinmonopoletProductUrl,
} from "@/lib/vinmonopolet-url";
import PurchaseFields, {
  defaultPurchaseDetails,
  purchaseDetailsError,
  type PurchaseDetails,
} from "./PurchaseFields";
import DrinkBottleConfirmation, { type AvailableBottle } from "./DrinkBottleConfirmation";

type ScanIntent = "add" | "out";
type IdentificationOrigin = "labels" | "vinmonopolet";
type ScanTag = { id: string; name: string; color: string; wineCount: number };
type ScanWine = {
  vintageId: string;
  name: string;
  producer: string | null;
  vintage: string;
  wineType: string;
  country: string | null;
  region: string | null;
  imageUrl: string | null;
  availableCount: number;
  tagIds: string[];
  availableBottles: AvailableBottle[];
};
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
  vintages: Array<{
    vintageId: string;
    vintage: string;
    drinkStart: string | null;
    drinkEnd: string | null;
    availableCount: number;
    consumedCount: number;
    latestAdded: string | null;
    vinmonopoletUrl: string | null;
    tagIds: string[];
  }>;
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
type CacheVerification = {
  required: boolean;
  correctVotes: number;
  incorrectVotes: number;
  totalVotes: number;
  userVote: "correct" | "incorrect" | null;
};
type ProductCacheDetails = {
  servedFromCache: true;
  cacheVersion: number;
  aiGenerated: boolean;
  aiEnrichedFields: string[];
  enrichmentAttempted: boolean;
  missingFields: string[];
  verification: CacheVerification;
};
type LookupResponse = KnownLookup | {
  kind: "suggestion";
  lookup: { kind: "found"; product: ProductSuggestion } | { kind: "not_found" | "unavailable"; message: string };
  cached: boolean;
  cache?: ProductCacheDetails;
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

type KnownVintageDraft = {
  vintage: string;
  drinkStart: string;
  drinkEnd: string;
};

type Props = {
  cellarId: string;
  wines: ScanWine[];
  tags: ScanTag[];
  action: <T>(payload: Record<string, unknown>) => Promise<T>;
  refresh: (quiet?: boolean) => Promise<void>;
  onClose: () => void;
  onOpenWine: (vintageId: string) => void;
  onDrink: (vintageId: string, bottleId: string) => void | Promise<void>;
};

const MAX_REGISTRATION_TAGS = 12;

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

const lookupFieldCopy: Record<string, string> = {
  name: "navn",
  producer: "produsent",
  wineType: "vintype",
  country: "land",
  region: "region",
  grapes: "druer",
  imageUrl: "bilde",
};

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Noe gikk galt. Prøv igjen.");
  return payload;
}

function Modal({ onClose, children, closeDisabled = false }: { onClose: () => void; children: ReactNode; closeDisabled?: boolean }) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => event.key === "Escape" && !closeDisabled && onClose();
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [closeDisabled, onClose]);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !closeDisabled && onClose()}>
      <section className="modal-card scan-modal label-scan-modal" role="dialog" aria-modal="true" aria-label="Legg til, drikk eller fjern flaske">
        <header className="modal-header">
          <h2>Skann flaske</h2>
          <button className="icon-button" type="button" disabled={closeDisabled} onClick={onClose} aria-label="Lukk"><X aria-hidden="true" /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

type ProgressStep = "barcode" | "url" | "front" | "back" | "analysis" | "confirm" | "find" | "outcome";

function ScanProgress({ active, intent, origin = "labels" }: { active: ProgressStep; intent: ScanIntent; origin?: IdentificationOrigin }) {
  const steps: ReadonlyArray<readonly [ProgressStep, string]> = intent === "add" && origin === "vinmonopolet" ? [
    ["url", "Lenke"],
    ["analysis", "Finn vin"],
    ["confirm", "Sjekk"],
  ] : intent === "add" ? [
    ["barcode", "Strekkode"],
    ["front", "Front"],
    ["back", "Bakside"],
    ["analysis", "Finn vin"],
    ["confirm", "Sjekk"],
  ] : [
    ["find", "Finn flaske"],
    ["analysis", "Les etikett"],
    ["confirm", "Sjekk"],
    ["outcome", "Velg"],
  ];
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

function suggestedPurchasePrice(candidate: WineCandidate): string {
  const value = candidate.vinmonopoletPriceNok;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  return new Intl.NumberFormat("nb-NO", {
    useGrouping: false,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formFromCandidate(candidate: WineCandidate, includeVinmonopoletPrice = false): WineForm {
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
    purchasePrice: includeVinmonopoletPrice ? suggestedPurchasePrice(candidate) : "",
  };
}

function formFromProduct(product: ProductSuggestion): WineForm {
  return { ...emptyForm(), name: product.name, producer: product.producer, wineType: product.wineType, country: product.country, region: product.region, grapes: product.grapes.join(", ") };
}

function draftFromKnownVintage(vintage: KnownLookup["vintages"][number] | undefined): KnownVintageDraft {
  return {
    vintage: vintage?.vintage ?? "",
    drinkStart: vintage?.drinkStart?.slice(0, 7) ?? "",
    drinkEnd: vintage?.drinkEnd?.slice(0, 7) ?? "",
  };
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

function formatTemperatureRange(range: WineCandidate["servingTemperatureC"]): string {
  if (!range) return "Ikke funnet";
  const number = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
  return range.minC === range.maxC
    ? `${number.format(range.minC)} °C`
    : `${number.format(range.minC)}–${number.format(range.maxC)} °C`;
}

function labelName(type: LabelImageType): string {
  return type === "front" ? "Frontetikett" : type === "back" ? "Baketikett" : "Ekstra etikett";
}

function RegistrationTagPicker({
  tags,
  selectedTagIds,
  newTagNames,
  onSelectedTagIdsChange,
  onNewTagNamesChange,
}: {
  tags: ScanTag[];
  selectedTagIds: string[];
  newTagNames: string[];
  onSelectedTagIdsChange: (tagIds: string[]) => void;
  onNewTagNamesChange: (tagNames: string[]) => void;
}) {
  const headingId = useId();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const selectedIds = new Set(selectedTagIds);
  const normalizedQuery = normalizeTagQuery(query);
  const orderedTags = orderTagsForPicker(tags, selectedTagIds);
  const matchingTags = orderedTags.filter((tag) => (
    !normalizedQuery || normalizeTagQuery(tag.name).includes(normalizedQuery)
  ));
  const exactExistingTag = normalizedQuery ? tags.find((tag) => tagNamesMatch(tag.name, query)) : undefined;
  const exactNewName = normalizedQuery ? newTagNames.find((name) => tagNamesMatch(name, query)) : undefined;
  const selectedTags = orderTagsForPicker(
    tags.filter((tag) => selectedIds.has(tag.id)),
    selectedTagIds,
  );
  const additionsCount = selectedTagIds.length + newTagNames.length;
  const selectedCount = selectedTags.length + newTagNames.length;

  const canAddAnother = () => {
    if (additionsCount < MAX_REGISTRATION_TAGS) return true;
    setError(`Du kan legge til opptil ${MAX_REGISTRATION_TAGS} merkelapper om gangen.`);
    return false;
  };

  const chooseExistingTag = (tag: ScanTag) => {
    setError(null);
    if (selectedIds.has(tag.id)) {
      onSelectedTagIdsChange(selectedTagIds.filter((tagId) => tagId !== tag.id));
      return;
    }
    if (canAddAnother()) onSelectedTagIdsChange([...selectedTagIds, tag.id]);
  };

  const addQuery = () => {
    const name = query.trim();
    if (!name) return;
    setError(null);
    if (exactExistingTag) {
      if (!selectedIds.has(exactExistingTag.id) && canAddAnother()) {
        onSelectedTagIdsChange([...selectedTagIds, exactExistingTag.id]);
      }
      setQuery("");
      return;
    }
    if (exactNewName) {
      setQuery("");
      return;
    }
    if (!canAddAnother()) return;
    onNewTagNamesChange([...newTagNames, name]);
    setQuery("");
  };

  return (
    <section className="registration-tag-picker full-field" aria-labelledby={headingId}>
      <div className="registration-tag-picker__heading">
        <span><Tags aria-hidden="true" /></span>
        <div><b id={headingId}>Merkelapper</b><small>Valgfritt · organiser vinen med det samme</small></div>
        <strong>{selectedCount} valgt</strong>
      </div>
      <p className="registration-tag-picker__help">Merkelappene lagres bare på flasken du legger til. Kopierte merkelapper kan fjernes før lagring.</p>
      {selectedCount > 0 && <div className="registration-tag-picker__selected" aria-label="Valgte merkelapper">
        {selectedTags.map((tag) => <button type="button" key={tag.id} onClick={() => chooseExistingTag(tag)} aria-label={`Fjern merkelappen ${tag.name}`}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />{tag.name}<X aria-hidden="true" /></button>)}
        {newTagNames.map((name) => <button type="button" key={normalizeTagQuery(name)} onClick={() => onNewTagNamesChange(newTagNames.filter((candidate) => !tagNamesMatch(candidate, name)))} aria-label={`Fjern den nye merkelappen ${name}`}><span className="tag-dot tag-dot--burgundy" aria-hidden="true" />{name}<X aria-hidden="true" /></button>)}
      </div>}
      <label className="registration-tag-picker__search" htmlFor={inputId}>
        <span>Søk eller opprett merkelapp</span>
        <span className="search-field"><Search aria-hidden="true" /><input id={inputId} type="search" value={query} maxLength={60} placeholder="For eksempel Kjøp igjen" onChange={(event) => { setQuery(event.target.value); setError(null); }} onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); addQuery(); }
          if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); setError(null); }
        }} /></span>
      </label>
      {matchingTags.length > 0 && <ul className="registration-tag-picker__list" aria-label="Tilgjengelige merkelapper">
        {matchingTags.map((tag) => {
          const selected = selectedIds.has(tag.id);
          return <li key={tag.id}><button type="button" className={selected ? "selected" : ""} aria-pressed={selected} onClick={() => chooseExistingTag(tag)}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" /><span><b>{tag.name}</b><small>{selected ? "Valgt" : `${tag.wineCount} ${tag.wineCount === 1 ? "vin" : "viner"}`}</small></span><span className="registration-tag-picker__check">{selected && <Check aria-hidden="true" />}</span></button></li>;
        })}
      </ul>}
      {normalizedQuery && !exactExistingTag && !exactNewName && <button className="registration-tag-picker__create" type="button" onClick={addQuery}><Plus aria-hidden="true" /><span><b>Opprett «{query.trim()}»</b><small>Merkelappen opprettes når vinen lagres</small></span><ChevronRight aria-hidden="true" /></button>}
      {!matchingTags.length && !normalizedQuery && !tags.length && <p className="registration-tag-picker__empty">Ingen merkelapper ennå. Skriv et navn for å opprette den første.</p>}
      {!matchingTags.length && normalizedQuery && (exactNewName || exactExistingTag) && <p className="registration-tag-picker__empty">Merkelappen er allerede valgt.</p>}
      {error && <p className="form-error registration-tag-picker__error" role="alert"><AlertTriangle aria-hidden="true" />{error}</p>}
    </section>
  );
}

export default function WineScanDialog({ cellarId, wines, tags, action, refresh, onClose, onOpenWine, onDrink }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const capturedRef = useRef<CapturedImage[]>([]);
  const knownLinkCopyResetRef = useRef<number | null>(null);
  const [mode, setMode] = useState<"intent" | "method" | "camera" | "manual" | "lookup" | "known" | "vinmonopolet" | "vinmonopoletError" | "labels" | "analysis" | "candidates" | "inventory" | "outcome" | "form" | "error">("intent");
  const [intent, setIntent] = useState<ScanIntent | null>(null);
  const [code, setCode] = useState("");
  const [vinmonopoletUrl, setVinmonopoletUrl] = useState("");
  const [vinmonopoletInputError, setVinmonopoletInputError] = useState("");
  const [vinmonopoletClipboardStatus, setVinmonopoletClipboardStatus] = useState("");
  const [vinmonopoletPasteBusy, setVinmonopoletPasteBusy] = useState(false);
  const [identificationOrigin, setIdentificationOrigin] = useState<IdentificationOrigin>("labels");
  const [labelSessionId] = useState(() => crypto.randomUUID());
  const [message, setMessage] = useState("");
  const [known, setKnown] = useState<KnownLookup | null>(null);
  const [selectedVintage, setSelectedVintage] = useState("");
  const [knownVintageDraft, setKnownVintageDraft] = useState<KnownVintageDraft>(() => draftFromKnownVintage(undefined));
  const [knownVintageError, setKnownVintageError] = useState("");
  const [showNewerVintage, setShowNewerVintage] = useState(false);
  const [knownLinkCopyStatus, setKnownLinkCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [productSuggestion, setProductSuggestion] = useState<ProductSuggestion | null>(null);
  const [productCache, setProductCache] = useState<ProductCacheDetails | null>(null);
  const [cacheVoteBusy, setCacheVoteBusy] = useState(false);
  const [cacheVoteMessage, setCacheVoteMessage] = useState("");
  const [cacheRemoved, setCacheRemoved] = useState(false);
  const [captured, setCaptured] = useState<CapturedImage[]>([]);
  const [preparingType, setPreparingType] = useState<LabelImageType | null>(null);
  const [identification, setIdentification] = useState<WineIdentification | null>(null);
  const [runId, setRunId] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState<WineCandidate | null>(null);
  const [form, setForm] = useState<WineForm>(emptyForm);
  const [candidateBaseline, setCandidateBaseline] = useState<WineForm | null>(null);
  const [knownPurchase, setKnownPurchase] = useState<PurchaseDetails>(defaultPurchaseDetails);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [newTagNames, setNewTagNames] = useState<string[]>([]);
  const [selectedOutWine, setSelectedOutWine] = useState<ScanWine | null>(null);
  const [inventoryQuery, setInventoryQuery] = useState("");
  const [showAllInventory, setShowAllInventory] = useState(false);
  const [showRemovalBottleSelection, setShowRemovalBottleSelection] = useState(false);
  const [showRemovalReasons, setShowRemovalReasons] = useState(false);
  const [showDrinkConfirmation, setShowDrinkConfirmation] = useState(false);
  const [selectedRemovalBottleId, setSelectedRemovalBottleId] = useState("");
  const [removalReason, setRemovalReason] = useState<"given_away" | "broken" | "other">("other");
  const [outError, setOutError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [analysisSeconds, setAnalysisSeconds] = useState(0);

  const stopCamera = useCallback(() => { controlsRef.current?.stop(); controlsRef.current = null; }, []);
  const close = useCallback(() => { stopCamera(); onClose(); }, [onClose, stopCamera]);
  useEffect(() => { capturedRef.current = captured; }, [captured]);
  useEffect(() => {
    if (mode !== "analysis") return;
    const interval = window.setInterval(() => setAnalysisSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(interval);
  }, [mode]);
  useEffect(() => () => {
    stopCamera();
    if (knownLinkCopyResetRef.current !== null) window.clearTimeout(knownLinkCopyResetRef.current);
    capturedRef.current.forEach((image) => {
      URL.revokeObjectURL(image.previewUrl);
      if (image.uploaded) {
        void fetch(`/api/label-images/${encodeURIComponent(image.uploaded.id)}`, { method: "DELETE" }).catch(() => undefined);
      }
    });
  }, [stopCamera]);
  useEffect(() => {
    // Keep the selected vintage in sync after refreshes, including 409 conflicts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedOutWine((current) => current ? wines.find((wine) => wine.vintageId === current.vintageId) ?? null : null);
  }, [wines]);

  const clearVinmonopoletInputFeedback = () => {
    setVinmonopoletInputError("");
    setVinmonopoletClipboardStatus("");
  };

  const chooseIntent = (nextIntent: ScanIntent) => {
    stopCamera();
    setIntent(nextIntent);
    setCode("");
    setVinmonopoletUrl("");
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("labels");
    setKnown(null);
    setKnownVintageDraft(draftFromKnownVintage(undefined));
    setKnownVintageError("");
    setShowNewerVintage(false);
    setKnownLinkCopyStatus("idle");
    setProductSuggestion(null);
    setProductCache(null);
    setCacheVoteMessage("");
    setCacheRemoved(false);
    setIdentification(null);
    setSelectedTagIds([]);
    setNewTagNames([]);
    setSelectedOutWine(null);
    setInventoryQuery("");
    setShowAllInventory(false);
    setShowRemovalBottleSelection(false);
    setShowRemovalReasons(false);
    setShowDrinkConfirmation(false);
    setSelectedRemovalBottleId("");
    setOutError(null);
    setMessage("");
    setMode("method");
  };

  const chooseLabelPhoto = () => {
    stopCamera();
    setCode("");
    setVinmonopoletUrl("");
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("labels");
    setShowNewerVintage(false);
    setMessage("");
    setMode("labels");
  };

  const returnToLabelPhotos = () => {
    stopCamera();
    setVinmonopoletUrl("");
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("labels");
    setShowNewerVintage(false);
    setMessage(code
      ? productSuggestion
        ? "Vi beholder strekkoden og opplysningene vi allerede fant. Ta etikettbilder for å finne riktig vin og årgang."
        : "Vi beholder strekkoden. Ta etikettbilder, så prøver vi å finne riktig vin og årgang."
      : "");
    setMode("labels");
  };

  const chooseVinmonopoletFromLabels = () => {
    setVinmonopoletUrl("");
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("vinmonopolet");
    setShowNewerVintage(false);
    setMessage("");
    setMode("vinmonopolet");
  };

  const chooseOutWine = (wine: ScanWine) => {
    setSelectedOutWine(wine);
    setShowRemovalBottleSelection(false);
    setShowRemovalReasons(false);
    setShowDrinkConfirmation(false);
    setSelectedRemovalBottleId("");
    setRemovalReason("other");
    setOutError(null);
    setMode("outcome");
  };

  const showIdentification = useCallback((nextRunId: string, next: WineIdentification, origin: IdentificationOrigin = "labels") => {
    setRunId(nextRunId);
    setIdentification(next);
    setIdentificationOrigin(origin);
    setMessage("");
    if (origin === "vinmonopolet" && (next.status === "not_found" || next.status === "insufficient_image" || next.candidates.length === 0)) {
      setMessage("Vi fant ikke vinopplysninger på den angitte siden. Kontroller lenken og prøv igjen.");
      setMode("vinmonopoletError");
    } else if (next.status === "insufficient_image") {
      setMessage("Bildene var ikke tydelige nok. Ta dem på nytt i godt lys, og få med hele etiketten.");
      setMode("labels");
    } else if (intent === "out") {
      setShowAllInventory(next.candidates.length === 0);
      setMode("inventory");
    } else {
      setMode("candidates");
    }
  }, [intent]);

  const lookup = useCallback(async (barcode: string) => {
    stopCamera();
    setMode("lookup");
    setCode(barcode);
    try {
      const result = await parseResponse<LookupResponse>(await fetch(`/api/lookup/${encodeURIComponent(barcode)}?cellar=${encodeURIComponent(cellarId)}`, { cache: "no-store" }));
      if (result.kind === "known") {
        setProductCache(null);
        setKnown(result);
        setNewTagNames([]);
        const firstVintage = intent === "out"
          ? result.vintages.find((vintage) => vintage.availableCount > 0)
          : result.vintages[0];
        setSelectedVintage(firstVintage?.vintageId ?? "");
        setSelectedTagIds(firstVintage?.tagIds ?? []);
        setKnownVintageDraft(draftFromKnownVintage(firstVintage));
        setKnownVintageError("");
        setShowNewerVintage(false);
        setKnownLinkCopyStatus("idle");
        setKnownPurchase(defaultPurchaseDetails());
        setPurchaseError(null);
        setMode("known");
      } else if (result.kind === "identification") {
        setProductCache(null);
        showIdentification(result.runId, result.identification, "labels");
      } else {
        if (intent === "out") setCode("");
        if (result.lookup.kind === "found") {
          const suggestion = result.lookup.product;
          setProductSuggestion(suggestion);
          setProductCache(result.cached ? result.cache ?? null : null);
          setCacheVoteMessage("");
          setCacheRemoved(false);
          setMessage(intent === "out"
            ? "Strekkoden er ikke koblet til en flaske i vinskapet. Ta bilde av etiketten, så leter vi blant flaskene dine."
            : "Vi fant noen opplysninger fra strekkoden. Ta bilder av etiketten for å finne riktig vin og årgang.");
        } else {
          setProductSuggestion(null);
          setProductCache(null);
          setMessage(intent === "out"
            ? "Vi fant ikke strekkoden i vinskapet. Ta bilde av etiketten, så prøver vi på nytt."
            : result.lookup.message);
        }
        setIdentificationOrigin("labels");
        setVinmonopoletUrl("");
        setMode("labels");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Strekkoden kunne ikke slås opp.");
      setMode("error");
    }
  }, [cellarId, intent, showIdentification, stopCamera]);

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
        setMessage(intent === "out"
          ? "Kameraet kunne ikke åpnes. Skriv inn strekkoden, ta et etikettbilde eller velg flasken fra vinskapet."
          : "Kameraet kunne ikke åpnes. Skriv inn strekkoden, ta etikettbilder eller registrer manuelt.");
        setMode("error");
      }
    });
    return () => { cancelled = true; stopCamera(); };
  }, [intent, lookup, mode, stopCamera]);

  const manualSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim()) void lookup(code.trim());
  };

  const chooseKnownVintage = (vintage: KnownLookup["vintages"][number]) => {
    setSelectedVintage(vintage.vintageId);
    setKnownVintageDraft(draftFromKnownVintage(vintage));
    setKnownVintageError("");
    setKnownLinkCopyStatus("idle");
    setSelectedTagIds(vintage.tagIds);
    setNewTagNames([]);
  };

  const openNewerVintage = () => {
    const inheritedUrl = newestVintageVinmonopoletUrl(known?.vintages ?? []);
    setVinmonopoletUrl(inheritedUrl ?? "");
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("vinmonopolet");
    setShowNewerVintage(true);
    setMessage("");
  };

  const copyKnownVinmonopoletUrl = async (url: string) => {
    if (knownLinkCopyResetRef.current !== null) window.clearTimeout(knownLinkCopyResetRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(url);
      setKnownLinkCopyStatus("copied");
    } catch {
      setKnownLinkCopyStatus("error");
    }
    knownLinkCopyResetRef.current = window.setTimeout(() => {
      setKnownLinkCopyStatus("idle");
      knownLinkCopyResetRef.current = null;
    }, 1800);
  };

  const returnToVinmonopoletEntry = () => {
    setMessage("");
    setMode(showNewerVintage ? "known" : "vinmonopolet");
  };

  const identifyVinmonopoletUrl = async (rawUrl: string, forceRefresh = false) => {
    const url = normalizeVinmonopoletProductUrl(rawUrl);
    if (!url) {
      setVinmonopoletInputError("Legg inn en gyldig produktside fra Vinmonopolet.");
      setVinmonopoletClipboardStatus("");
      setMode(showNewerVintage ? "known" : "vinmonopolet");
      return;
    }
    stopCamera();
    setVinmonopoletUrl(url);
    clearVinmonopoletInputFeedback();
    setIdentificationOrigin("vinmonopolet");
    setIdentification(null);
    setSelectedCandidate(null);
    if (!code) {
      setProductSuggestion(null);
      setProductCache(null);
    }
    setAnalysisSeconds(0);
    setMessage("");
    setBusy(true);
    setMode("analysis");
    try {
      const result = await parseResponse<{
        runId: string;
        identification: WineIdentification;
        vinmonopoletUrl?: string;
        normalizedUrl?: string;
        sourceUrl?: string;
      }>(await fetch("/api/wine-identification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cellarId,
          ...(code ? { barcode: code } : {}),
          vinmonopoletUrl: url,
          ...(forceRefresh ? { forceRefresh: true } : {}),
        }),
      }));
      setVinmonopoletUrl(result.vinmonopoletUrl ?? result.normalizedUrl ?? result.sourceUrl ?? url);
      showIdentification(result.runId, result.identification, "vinmonopolet");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vi fant ikke den angitte siden hos Vinmonopolet.");
      setMode("vinmonopoletError");
    } finally {
      setBusy(false);
    }
  };

  const pasteVinmonopoletUrl = async () => {
    if (vinmonopoletPasteBusy) return;
    clearVinmonopoletInputFeedback();
    if (typeof navigator.clipboard?.readText !== "function") {
      setVinmonopoletInputError("Nettleseren støtter ikke å lime inn lenken her. Lim den inn manuelt i feltet.");
      return;
    }

    setVinmonopoletPasteBusy(true);
    try {
      const clipboardText = await navigator.clipboard.readText();
      const url = extractVinmonopoletProductUrl(clipboardText);
      if (!url) {
        setVinmonopoletInputError("Utklippstavlen inneholder ingen gyldig produktlenke fra Vinmonopolet.");
        return;
      }
      setVinmonopoletUrl(url);
      setVinmonopoletClipboardStatus("Vinmonopolet-lenken er limt inn.");
    } catch (error) {
      setVinmonopoletClipboardStatus(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Direkte tilgang ble blokkert. Klikk i feltet og lim inn med Ctrl+V eller ⌘+V."
        : "Vi fikk ikke lest utklippstavlen fra knappen. Klikk i feltet og lim inn med Ctrl+V eller ⌘+V.");
    } finally {
      setVinmonopoletPasteBusy(false);
    }
  };

  const handleVinmonopoletPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const clipboardText = event.clipboardData.getData("text");
    const url = extractVinmonopoletProductUrl(clipboardText);
    event.preventDefault();
    clearVinmonopoletInputFeedback();
    if (!url) {
      setVinmonopoletInputError("Utklippstavlen inneholder ingen gyldig produktlenke fra Vinmonopolet.");
      return;
    }
    setVinmonopoletUrl(url);
    setVinmonopoletClipboardStatus("Vinmonopolet-lenken er limt inn.");
  };

  const vinmonopoletSubmit = (event: FormEvent) => {
    event.preventDefault();
    void identifyVinmonopoletUrl(vinmonopoletUrl);
  };

  const addKnown = async () => {
    if (!known) return;
    const selected = known.vintages.find((vintage) => vintage.vintageId === selectedVintage);
    if (!selected) return;
    if (!knownVintageDraft.vintage.trim()) {
      setKnownVintageError("Oppgi riktig årgang før du legger til flasken.");
      return;
    }
    if (
      (knownVintageDraft.drinkStart && !knownVintageDraft.drinkEnd)
      || (!knownVintageDraft.drinkStart && knownVintageDraft.drinkEnd)
      || (knownVintageDraft.drinkStart && knownVintageDraft.drinkEnd && knownVintageDraft.drinkStart > knownVintageDraft.drinkEnd)
    ) {
      setKnownVintageError("Drikkeperioden må ha gyldig start og slutt.");
      return;
    }
    const validationError = purchaseDetailsError(knownPurchase);
    if (validationError) {
      setPurchaseError(validationError);
      return;
    }
    setBusy(true);
    try {
      await action({
        action: "addWine",
        ...known.product,
        knownVintageId: selected.vintageId,
        vintage: knownVintageDraft.vintage,
        drinkStart: knownVintageDraft.drinkStart,
        drinkEnd: knownVintageDraft.drinkEnd,
        count: 1,
        ...knownPurchase,
        tagIds: selectedTagIds,
        newTagNames,
      });
      await refresh(true);
      close();
    } catch (error) {
      setKnownVintageError(error instanceof Error ? error.message : "Flasken kunne ikke legges til.");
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
    if (code) body.set("barcode", code); else body.set("labelSessionId", labelSessionId);
    body.set("labelType", image.labelType);
    body.set("width", String(image.width));
    body.set("height", String(image.height));
    body.set("image", image.blob, `${image.labelType}.jpg`);
    return parseResponse<UploadedImage>(await fetch("/api/label-images", { method: "POST", body }));
  };

  const analyze = async () => {
    setBusy(true);
    setAnalysisSeconds(0);
    setMode("analysis");
    setMessage("");
    try {
      const imagesToUpload = captured;
      const uploaded = await Promise.all(imagesToUpload.map(uploadImage));
      setCaptured((current) => current.map((image) => {
        const index = imagesToUpload.findIndex((source) => source.localId === image.localId);
        return index >= 0 ? { ...image, uploaded: uploaded[index] } : image;
      }));
      const result = await parseResponse<{
        runId: string;
        identification: WineIdentification;
        cached: boolean;
        discardedImageIds?: string[];
      }>(await fetch("/api/wine-identification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cellarId,
          ...(code ? { barcode: code } : { labelSessionId }),
          imageIds: uploaded.map((image) => image.id),
          retainOverviewImage: intent === "add",
        }),
      }));
      const discardedImageIds = new Set(result.discardedImageIds ?? []);
      if (discardedImageIds.size) {
        setCaptured((current) => current.map((image) => image.uploaded && discardedImageIds.has(image.uploaded.id)
          ? { ...image, uploaded: undefined }
          : image));
      }
      showIdentification(result.runId, result.identification, "labels");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vi klarte ikke å finne vinen. Prøv igjen eller registrer manuelt.");
      setMode("labels");
    } finally { setBusy(false); }
  };

  const chooseCandidate = (candidate: WineCandidate) => {
    const candidateForm = formFromCandidate(candidate, identificationOrigin === "vinmonopolet");
    const next = known && showNewerVintage ? {
      ...candidateForm,
      name: known.product.name,
      producer: known.product.producer ?? "",
      wineType: known.product.wineType,
      country: known.product.country ?? "",
      region: known.product.region ?? "",
      grapes: known.product.grapes.join(", "),
      purchaseDate: knownPurchase.purchaseDate,
      purchasePrice: knownPurchase.purchasePrice || candidateForm.purchasePrice,
    } : candidateForm;
    setSelectedCandidate(candidate);
    setForm(next);
    setCandidateBaseline(candidateForm);
    setPurchaseError(null);
    setMode("form");
  };

  const openManual = () => {
    const next = productSuggestion ? formFromProduct(productSuggestion) : emptyForm();
    setVinmonopoletUrl("");
    setIdentificationOrigin("labels");
    setSelectedCandidate(null);
    setCandidateBaseline(null);
    setForm(next);
    setPurchaseError(null);
    setMode("form");
  };

  const openInventory = () => {
    stopCamera();
    setCode("");
    setKnown(null);
    setSelectedVintage("");
    setInventoryQuery("");
    setShowAllInventory(true);
    setMessage("");
    setMode("inventory");
  };

  const drinkSelected = async (bottleId: string) => {
    if (!selectedOutWine?.availableBottles.some((bottle) => bottle.bottleId === bottleId)) return;
    setBusy(true);
    setOutError(null);
    try {
      await onDrink(selectedOutWine.vintageId, bottleId);
    } catch (error) {
      setOutError(error instanceof Error ? error.message : "Flasken kunne ikke registreres som drukket.");
    } finally {
      setBusy(false);
    }
  };

  const removeSelected = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedOutWine?.availableBottles.some((bottle) => bottle.bottleId === selectedRemovalBottleId)) return;
    setBusy(true);
    setOutError(null);
    try {
      await action({ action: "removeBottle", vintageId: selectedOutWine.vintageId, bottleId: selectedRemovalBottleId, reason: removalReason });
      await refresh(true);
      close();
    } catch (error) {
      setOutError(error instanceof Error ? error.message : "Flasken kunne ikke fjernes.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCachedLookup = async (verdict: "correct" | "incorrect") => {
    if (!productCache || !code || cacheRemoved) return;
    setCacheVoteBusy(true);
    setCacheVoteMessage("");
    try {
      const result = await parseResponse<{
        removed: boolean;
        verification: CacheVerification;
      }>(await fetch(`/api/lookup/${encodeURIComponent(code)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cellarId, cacheVersion: productCache.cacheVersion, verdict }),
      }));
      setProductCache((current) => current ? { ...current, verification: result.verification } : current);
      setCacheRemoved(result.removed);
      setCacheVoteMessage(result.removed
        ? "Takk. Dette oppslaget hadde nok negative vurderinger og er nå fjernet fra hurtiglageret."
        : verdict === "correct"
          ? "Takk – vurderingen din er registrert."
          : "Takk. Kontroller og rett opplysningene før du legger vinen i vinskapet.");
    } catch (error) {
      setCacheVoteMessage(error instanceof Error ? error.message : "Vurderingen kunne ikke lagres.");
    } finally {
      setCacheVoteBusy(false);
    }
  };

  const saveWine = async (event: FormEvent) => {
    event.preventDefault();
    const cacheNeedsVerification = Boolean(
      productSuggestion
      && !selectedCandidate
      && productCache?.verification.required
      && !productCache.verification.userVote
      && !cacheRemoved,
    );
    if (cacheNeedsVerification) {
      setCacheVoteMessage("Bekreft først om opplysningene fra hurtiglageret stemmer.");
      return;
    }
    const validationError = purchaseDetailsError(form);
    if (validationError) {
      setPurchaseError(validationError);
      return;
    }
    setBusy(true);
    try {
      const source = selectedCandidate && identification
        ? identification.sources.find((item) => selectedCandidate.fieldClaims.some((claim) =>
            claim.origin === "external" && claim.sourceIds.includes(item.sourceId),
          ))
        : null;
      await action({
        action: "addWine",
        barcode: code,
        ...form,
        dataSource: selectedCandidate ? "openai_label" : productCache?.aiGenerated ? "openai_cache" : productSuggestion?.source ?? "manual",
        sourceUrl: identificationOrigin === "vinmonopolet" && vinmonopoletUrl
          ? vinmonopoletUrl
          : source?.url ?? productSuggestion?.sourceUrl ?? null,
        overviewImageId: captured.find((image) => image.labelType === "front")?.uploaded?.id,
        identificationRunId: selectedCandidate ? runId : undefined,
        identificationCandidateId: selectedCandidate?.candidateId,
        candidateEdited: candidateBaseline ? identificationFields(form) !== identificationFields(candidateBaseline) : false,
        tagIds: selectedTagIds,
        newTagNames,
      });
      await refresh(true);
      close();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vinen kunne ikke lagres.");
    } finally { setBusy(false); }
  };

  const front = captured.find((image) => image.labelType === "front");
  const back = captured.find((image) => image.labelType === "back");
  const qualityReady = Boolean(front && (intent === "out" || back) && captured.every((image) =>
    !image.issues.some((issue) => issue.severity === "error") && (image.issues.length === 0 || image.warningsAccepted),
  ));
  const selectedKnown = known?.vintages.find((vintage) => vintage.vintageId === selectedVintage);
  const selectedKnownWine = selectedKnown ? wines.find((wine) => wine.vintageId === selectedKnown.vintageId) : null;
  const selectedKnownVinmonopoletUrl = normalizeVinmonopoletProductUrl(selectedKnown?.vinmonopoletUrl);
  const newerVinmonopoletUrlIsValid = normalizeVinmonopoletProductUrl(vinmonopoletUrl) !== null;
  const newerVinmonopoletLocalError = Boolean(vinmonopoletUrl.trim() && !newerVinmonopoletUrlIsValid && !vinmonopoletInputError);
  const cacheNeedsVerification = Boolean(
    productSuggestion
    && !selectedCandidate
    && productCache?.verification.required
    && !productCache.verification.userVote
    && !cacheRemoved,
  );
  const aiEnrichedLabels = productCache?.aiEnrichedFields.map((field) => lookupFieldCopy[field] ?? field) ?? [];
  const rankedInventory = useMemo(
    () => rankInventoryWineMatches(wines, identification?.candidates ?? []).map((match) => match.wine),
    [identification?.candidates, wines],
  );
  const inventoryChoices = useMemo(() => {
    const source = showAllInventory ? wines.filter((wine) => wine.availableCount > 0) : rankedInventory;
    const query = inventoryQuery.trim().toLocaleLowerCase("nb-NO");
    return source
      .filter((wine) => !query || `${wine.name} ${wine.producer ?? ""} ${wine.vintage}`.toLocaleLowerCase("nb-NO").includes(query))
      .sort((left, right) => left.name.localeCompare(right.name, "nb-NO") || right.vintage.localeCompare(left.vintage, "nb-NO"));
  }, [inventoryQuery, rankedInventory, showAllInventory, wines]);

  const scanIntent = intent ?? "add";
  const isVinmonopoletIdentification = identificationOrigin === "vinmonopolet";
  const labelTypes: LabelImageType[] = intent === "out" ? ["front"] : ["front", "back"];
  const codeReadout = code ? <div className="source-note scan-code-readout"><ScanLine aria-hidden="true" /><span><small>Skannet strekkode</small><b>{code}</b></span></div> : null;
  const linkedBarcodeReadout = code ? <div className="source-note scan-code-readout linked-barcode-readout"><ScanLine aria-hidden="true" /><span><small>Koblet strekkode</small><b>{code}</b></span></div> : null;
  const vinmonopoletReadout = vinmonopoletUrl ? <div className="source-note vinmonopolet-url-readout"><Link2 aria-hidden="true" /><span><small>Vinmonopolet-lenke</small><b>{vinmonopoletUrl}</b></span></div> : null;

  return (
    <Modal onClose={close} closeDisabled={busy}>
      {mode === "intent" && <div className="scan-choice-screen">
        <header><span className="eyebrow">Først velger du handling</span><h3>Hva vil du gjøre?</h3><p>Da viser vi bare stegene du trenger.</p></header>
        <div className="scan-intent-grid">
          <button type="button" className="scan-intent-card scan-intent-card--add" onClick={() => chooseIntent("add")}>
            <span><Plus aria-hidden="true" /></span><b>Legg til flaske</b><small>Registrer en ny flaske i vinskapet.</small><ChevronRight aria-hidden="true" />
          </button>
          <button type="button" className="scan-intent-card" onClick={() => chooseIntent("out")}>
            <span><WineIcon aria-hidden="true" /></span><b>Drikk eller fjern</b><small>Finn en flaske som skal ut av vinskapet.</small><ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>}

      {mode === "method" && intent && <div className="scan-choice-screen scan-method-screen">
        <button className="back-button choice-back-button" type="button" onClick={() => { setIntent(null); setMode("intent"); }}><ArrowLeft /> Tilbake</button>
        <header><span className="eyebrow">{intent === "add" ? "Legg til flaske" : "Drikk eller fjern"}</span><h3>Hvordan vil du finne vinen?</h3><p>{intent === "add" ? "Bruk strekkode, Vinmonopolet-lenke eller etikettbilder." : "Vi leter bare blant flaskene som allerede er i vinskapet."}</p></header>
        <div className="scan-method-list">
          <button type="button" onClick={() => { setVinmonopoletUrl(""); setIdentificationOrigin("labels"); setMode("camera"); }}><span><ScanLine aria-hidden="true" /></span><b>Skann strekkoden</b><small>Hold kameraet mot koden på flasken.</small><ChevronRight aria-hidden="true" /></button>
          {intent === "add" && <button type="button" onClick={() => { setCode(""); setVinmonopoletUrl(""); clearVinmonopoletInputFeedback(); setIdentificationOrigin("vinmonopolet"); setMessage(""); setMode("vinmonopolet"); }}><span><Link2 aria-hidden="true" /></span><b>Bruk Vinmonopolet-lenke</b><small>Lim inn lenken til produktet hos Vinmonopolet.</small><ChevronRight aria-hidden="true" /></button>}
          <button type="button" onClick={chooseLabelPhoto}><span><Camera aria-hidden="true" /></span><b>{intent === "out" ? "Ta bilde av etiketten" : "Ta etikettbilder"}</b><small>{intent === "out" ? "Passer når flasken ikke har strekkode." : "Vi leser navn, produsent og årgang."}</small><ChevronRight aria-hidden="true" /></button>
          {intent === "out" && <button type="button" onClick={openInventory}><span><Search aria-hidden="true" /></span><b>Velg fra vinskapet</b><small>Finn flasken i listen din.</small><ChevronRight aria-hidden="true" /></button>}
        </div>
        {intent === "add" && <button className="text-button scan-method-fallback" type="button" onClick={openManual}><Keyboard aria-hidden="true" /> Registrer manuelt</button>}
      </div>}

      {mode === "vinmonopolet" && <><ScanProgress active="url" intent="add" origin="vinmonopolet" /><form className="scan-step vinmonopolet-url-step" noValidate onSubmit={vinmonopoletSubmit}><button className="back-button" type="button" onClick={() => code ? returnToLabelPhotos() : setMode("method")}><ArrowLeft /> {code ? "Tilbake til etikettbilder" : "Tilbake til valg"}</button><div className="step-icon"><Link2 aria-hidden="true" /></div><span className="eyebrow">Vinmonopolet-lenke</span><h3>Lim inn lenken til vinen</h3><p>Vi bruker produktsiden som hovedkilde og søker etter utfyllende informasjon på nettet.</p>{linkedBarcodeReadout}<div className="vinmonopolet-url-field"><label htmlFor="vinmonopolet-url">Lenke til produktsiden</label><div className="vinmonopolet-url-input-row"><input id="vinmonopolet-url" type="url" inputMode="url" autoComplete="url" required value={vinmonopoletUrl} aria-invalid={Boolean(vinmonopoletInputError)} aria-describedby={`vinmonopolet-url-help${vinmonopoletInputError ? " vinmonopolet-url-error" : ""}${vinmonopoletClipboardStatus ? " vinmonopolet-url-status" : ""}`} onPaste={handleVinmonopoletPaste} onChange={(event) => { setVinmonopoletUrl(event.target.value); clearVinmonopoletInputFeedback(); }} placeholder="https://www.vinmonopolet.no/.../p/11750201" /><button type="button" disabled={vinmonopoletPasteBusy} onClick={() => void pasteVinmonopoletUrl()} aria-label="Lim inn Vinmonopolet-lenke fra utklippstavlen" title="Lim inn fra utklippstavlen">{vinmonopoletPasteBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <ClipboardPaste aria-hidden="true" />}</button></div><small className="vinmonopolet-url-help" id="vinmonopolet-url-help">Bruk en full produktlenke fra vinmonopolet.no. Tekst rundt lenken fjernes automatisk når du bruker innlimingsknappen.</small>{vinmonopoletInputError && <small className="form-error vinmonopolet-url-error" id="vinmonopolet-url-error" role="alert"><AlertTriangle aria-hidden="true" />{vinmonopoletInputError}</small>}{vinmonopoletClipboardStatus && <small className="vinmonopolet-url-help vinmonopolet-url-status" id="vinmonopolet-url-status" role="status">{vinmonopoletClipboardStatus}</small>}<span className="sr-only" role="status" aria-live="polite">{vinmonopoletClipboardStatus}</span></div><button className="primary-button" disabled={!vinmonopoletUrl.trim() || vinmonopoletPasteBusy}>Finn vinen <ChevronRight /></button></form></>}

      {mode === "vinmonopoletError" && <><ScanProgress active="url" intent="add" origin="vinmonopolet" /><div className="scan-step vinmonopolet-error-step"><button className="back-button" type="button" onClick={returnToVinmonopoletEntry}><ArrowLeft /> Endre lenken</button><div className="step-icon step-icon--warning"><AlertTriangle aria-hidden="true" /></div><span className="eyebrow">Vinmonopolet-lenke</span><h3>Vi fant ikke den angitte siden</h3><p role="alert">{message || "Kontroller lenken og prøv igjen, eller bruk etikettbilder for å identifisere vinen."}</p>{linkedBarcodeReadout}{vinmonopoletReadout}<div className="button-row vinmonopolet-error-actions"><button className="primary-button" type="button" disabled={busy || !vinmonopoletUrl} onClick={() => void identifyVinmonopoletUrl(vinmonopoletUrl, showNewerVintage)}><RotateCcw /> Prøv lenken på nytt</button><button className="secondary-button" type="button" disabled={busy} onClick={returnToLabelPhotos}><Camera /> Bruk etikettbilder</button></div></div></>}

      {mode === "camera" && <><ScanProgress active={scanIntent === "out" ? "find" : "barcode"} intent={scanIntent} /><div className="camera-view"><video ref={videoRef} muted playsInline aria-label="Kamerabilde for strekkodeskanning" /><button className="camera-back-button" type="button" onClick={() => { stopCamera(); setMode("method"); }}><ArrowLeft /> Bytt måte</button><div className="scan-frame"><span /><span /><span /><span /></div><div className="camera-copy"><b>Hold strekkoden innenfor rammen</b><small>{scanIntent === "out" ? "Vi finner flasken i vinskapet ditt." : "Vi finner vinen og hjelper deg å legge den til."}</small></div><button className="camera-manual" type="button" onClick={() => { stopCamera(); setMode("manual"); }}><Keyboard /> Skriv inn koden</button></div></>}

      {mode === "manual" && <><ScanProgress active={scanIntent === "out" ? "find" : "barcode"} intent={scanIntent} /><form className="scan-step" onSubmit={manualSubmit}><button className="back-button" type="button" onClick={() => setMode("camera")}><ArrowLeft /> Tilbake til kamera</button><div className="step-icon"><Keyboard /></div><span className="eyebrow">Skriv inn strekkoden</span><h3>Skriv inn nummeret under strekkoden</h3><p>Du finner nummeret rett under de svarte strekene.</p><label>Strekkode<input inputMode="numeric" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} placeholder="7090057530011" /></label><button className="primary-button" disabled={!code}>Finn vinen <ChevronRight /></button></form></>}

      {mode === "lookup" && <><ScanProgress active={scanIntent === "out" ? "find" : "barcode"} intent={scanIntent} /><div className="scan-step scan-loading" role="status"><LoaderCircle className="spin" /><span className="eyebrow">Strekkode {code}</span><h3>Ser etter vinen</h3><p>{scanIntent === "out" ? "Vi leter blant flaskene i vinskapet ditt." : "Vi sjekker om vinen allerede finnes i vinskapet."}</p></div></>}

      {mode === "error" && <><ScanProgress active={scanIntent === "out" ? "find" : "barcode"} intent={scanIntent} /><div className="scan-step"><div className="step-icon step-icon--warning"><AlertTriangle /></div><h3>Vi trenger en annen vei</h3><p>{message}</p>{codeReadout}<div className="button-row"><button className="secondary-button" type="button" onClick={() => setMode("camera")}><Camera /> Prøv kamera igjen</button><button className="primary-button" type="button" onClick={() => setMode("manual")}><Keyboard /> Skriv inn kode</button></div>{scanIntent === "out" ? <><button className="text-button manual-fallback" type="button" onClick={chooseLabelPhoto}>Ta bilde av etiketten</button><button className="text-button" type="button" onClick={openInventory}>Velg fra vinskapet</button></> : <button className="text-button manual-fallback" type="button" onClick={openManual}>Registrer vin manuelt</button>}</div></>}

      {mode === "known" && known && <><ScanProgress active="confirm" intent={scanIntent} /><div className="scan-result">
        <div className="found-banner"><CircleCheck /><span><small>{scanIntent === "out" ? "Fant vinen i vinskapet – velg årgang" : "Vinen finnes fra før – velg årgang"}</small><b>{known.product.name}</b><em>{known.product.producer || "Produsent ikke oppgitt"}</em></span></div>
        {codeReadout}
        <fieldset className="vintage-picker"><legend>Velg riktig årgang</legend>{known.vintages.map((vintage) => {
          const unavailable = scanIntent === "out" && vintage.availableCount < 1;
          const inventoryCopy = `${vintage.availableCount} på lager${vintage.consumedCount ? ` · ${vintage.consumedCount} drukket` : ""}`;
          return <label key={vintage.vintageId} className={`${selectedVintage === vintage.vintageId ? "selected" : ""} ${unavailable ? "disabled" : ""}`} aria-label={`Velg årgang ${vintage.vintage}`}><input type="radio" name="known-vintage" checked={selectedVintage === vintage.vintageId} disabled={unavailable} onChange={() => chooseKnownVintage(vintage)} /><span><b>{vintage.vintage}</b><small>{inventoryCopy} · {vintage.drinkEnd ? `drikk innen ${vintage.drinkEnd.slice(0, 4)}` : "ukjent drikkeperiode"}</small></span></label>;
        })}</fieldset>
        {scanIntent === "add" ? <>
          <div className={`different-vintage ${showNewerVintage ? "different-vintage--open" : ""}`}>
            <b>Har du en nyere årgang?</b>
            <p>Hent oppdaterte opplysninger fra Vinmonopolet, eller bruk etikettbilder.</p>
            {!showNewerVintage ? <div className="button-row"><button className="secondary-button" type="button" onClick={openNewerVintage}><Link2 /> Legg til nyere årgang</button><button className="text-button" type="button" onClick={() => { setShowNewerVintage(false); setMode("labels"); }}><Camera /> Bruk etikettbilder</button></div> : <form className="newer-vintage-link" noValidate onSubmit={(event) => { event.preventDefault(); void identifyVinmonopoletUrl(vinmonopoletUrl, true); }}>
              <div className="newer-vintage-link__heading"><span className="eyebrow">Nyere årgang</span><b>Hent opplysninger for årgangen</b><small>Kontroller den forhåndsutfylte lenken, eller lim inn en annen.</small></div>
              <div className="vinmonopolet-url-field"><label htmlFor="newer-vintage-url">Lenke til produktsiden</label><div className="vinmonopolet-url-input-row"><input id="newer-vintage-url" type="url" inputMode="url" autoComplete="url" required value={vinmonopoletUrl} aria-invalid={newerVinmonopoletLocalError || Boolean(vinmonopoletInputError)} aria-describedby={`newer-vintage-url-help${newerVinmonopoletLocalError ? " newer-vintage-url-local-error" : ""}${vinmonopoletInputError ? " newer-vintage-url-error" : ""}${vinmonopoletClipboardStatus ? " newer-vintage-url-status" : ""}`} onPaste={handleVinmonopoletPaste} onChange={(event) => { setVinmonopoletUrl(event.target.value); clearVinmonopoletInputFeedback(); }} placeholder="https://www.vinmonopolet.no/.../p/11750201" /><button type="button" disabled={vinmonopoletPasteBusy} onClick={() => void pasteVinmonopoletUrl()} aria-label="Lim inn Vinmonopolet-lenke fra utklippstavlen" title="Lim inn fra utklippstavlen">{vinmonopoletPasteBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <ClipboardPaste aria-hidden="true" />}</button></div><small className="vinmonopolet-url-help" id="newer-vintage-url-help">Bruk en full produktlenke fra vinmonopolet.no.</small>{newerVinmonopoletLocalError && <small className="form-error vinmonopolet-url-error" id="newer-vintage-url-local-error" role="alert"><AlertTriangle aria-hidden="true" />Legg inn en gyldig produktside fra Vinmonopolet.</small>}{vinmonopoletInputError && <small className="form-error vinmonopolet-url-error" id="newer-vintage-url-error" role="alert"><AlertTriangle aria-hidden="true" />{vinmonopoletInputError}</small>}{vinmonopoletClipboardStatus && <small className="vinmonopolet-url-help vinmonopolet-url-status" id="newer-vintage-url-status" role="status">{vinmonopoletClipboardStatus}</small>}<span className="sr-only" role="status" aria-live="polite">{vinmonopoletClipboardStatus}</span></div>
              <div className="button-row"><button className="primary-button" disabled={busy || vinmonopoletPasteBusy || !newerVinmonopoletUrlIsValid}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />} Hent opplysninger for årgangen</button><button className="text-button" type="button" onClick={() => { setShowNewerVintage(false); clearVinmonopoletInputFeedback(); }}>Avbryt</button></div>
            </form>}
          </div>
          {selectedKnown && <section className="known-vintage-review" aria-labelledby="known-vintage-review-title">
            <div className="known-vintage-review__heading"><b id="known-vintage-review-title">Kontroller årgang og drikkeperiode</b><p>Sjekk opplysningene mot flasken før du legger den til.</p></div>
            <div className="known-vintage-review__fields">
              <label>Årgang<input value={knownVintageDraft.vintage} onChange={(event) => { setKnownVintageDraft((current) => ({ ...current, vintage: event.target.value.replace(/[^\dA-Za-zæøåÆØÅ.]/g, "").slice(0, 7) })); setKnownVintageError(""); }} /></label>
              <label>Drikk fra<input type="month" value={knownVintageDraft.drinkStart} onChange={(event) => { setKnownVintageDraft((current) => ({ ...current, drinkStart: event.target.value })); setKnownVintageError(""); }} /></label>
              <label>Drikk til<input type="month" value={knownVintageDraft.drinkEnd} onChange={(event) => { setKnownVintageDraft((current) => ({ ...current, drinkEnd: event.target.value })); setKnownVintageError(""); }} /></label>
            </div>
            {selectedKnownVinmonopoletUrl && <button className={`secondary-button known-link-copy ${knownLinkCopyStatus === "copied" ? "is-copied" : knownLinkCopyStatus === "error" ? "is-error" : ""}`} type="button" onClick={() => void copyKnownVinmonopoletUrl(selectedKnownVinmonopoletUrl)}>{knownLinkCopyStatus === "copied" ? <Check aria-hidden="true" /> : knownLinkCopyStatus === "error" ? <AlertTriangle aria-hidden="true" /> : <Copy aria-hidden="true" />}{knownLinkCopyStatus === "copied" ? "Vinmonopolet-lenken er kopiert" : knownLinkCopyStatus === "error" ? "Prøv å kopiere igjen" : "Kopier Vinmonopolet-lenke"}</button>}
            <span className="sr-only" role="status" aria-live="polite">{knownLinkCopyStatus === "copied" ? "Vinmonopolet-lenken er kopiert." : knownLinkCopyStatus === "error" ? "Vinmonopolet-lenken kunne ikke kopieres. Prøv igjen." : ""}</span>
            {knownVintageError && <p className="form-error known-vintage-review__error" role="alert"><AlertTriangle aria-hidden="true" />{knownVintageError}</p>}
          </section>}
          <PurchaseFields
            {...knownPurchase}
            compact
            error={purchaseError}
            onPurchaseDateChange={(purchaseDate) => { setKnownPurchase((current) => ({ ...current, purchaseDate })); setPurchaseError(null); }}
            onPurchasePriceChange={(purchasePrice) => { setKnownPurchase((current) => ({ ...current, purchasePrice })); setPurchaseError(null); }}
          />
          <RegistrationTagPicker
            tags={tags}
            selectedTagIds={selectedTagIds}
            newTagNames={newTagNames}
            onSelectedTagIdsChange={setSelectedTagIds}
            onNewTagNamesChange={setNewTagNames}
          />
          <div className="known-actions known-actions--single"><button className="primary-button" type="button" disabled={busy || !selectedKnown} onClick={() => void addKnown()}><Plus /> Legg til flaske</button><button className="text-button" type="button" disabled={!selectedKnownWine} onClick={() => selectedKnown && onOpenWine(selectedKnown.vintageId)}>Se detaljer</button></div>
        </> : <>
          <div className="known-actions known-actions--single"><button className="primary-button" type="button" disabled={!selectedKnownWine || !selectedKnown?.availableCount} onClick={() => selectedKnownWine && chooseOutWine(selectedKnownWine)}><ChevronRight /> Fortsett med denne flasken</button><button className="text-button" type="button" disabled={!selectedKnownWine} onClick={() => selectedKnown && onOpenWine(selectedKnown.vintageId)}>Se detaljer</button></div>
          <div className="different-vintage"><b>Finner du ikke riktig årgang?</b><p>Ta bilde av etiketten eller velg flasken fra vinskapet.</p><div className="button-row"><button className="secondary-button" type="button" onClick={chooseLabelPhoto}><Camera /> Ta etikettbilde</button><button className="text-button" type="button" onClick={openInventory}>Velg fra vinskapet</button></div></div>
        </>}
      </div></>}

      {mode === "labels" && <><ScanProgress active={scanIntent === "out" ? "find" : !front ? "front" : !back ? "back" : "analysis"} intent={scanIntent} /><div className="label-capture"><header><span className="eyebrow">{scanIntent === "out" ? "Finn flasken uten strekkode" : "Etikettbilder"}</span><h3>{scanIntent === "out" ? "Ta bilde av frontetiketten" : "Ta bilde av begge etikettene"}</h3><p>{scanIntent === "out" ? "Få med navn, produsent og årgang. Du kan legge til flere bilder hvis noe er uklart." : "Hold flasken i godt lys, og få med hele etiketten."}</p></header>{message && <div className="inline-alert" role="status"><AlertTriangle aria-hidden="true" /><span>{message}</span></div>}{scanIntent === "add" && code && <section className="barcode-vinmonopolet-option" aria-label="Alternativ til etikettbilder"><div><Link2 aria-hidden="true" /><span><b>Har du lenken fra Vinmonopolet?</b><small>Vi beholder strekkoden <strong>{code}</strong> og bruker lenken som hovedkilde.</small></span></div><button className="secondary-button" type="button" onClick={chooseVinmonopoletFromLabels}><Link2 /> Bruk Vinmonopolet-lenke</button></section>}<div className={`label-grid ${scanIntent === "out" ? "label-grid--single" : ""}`}>{labelTypes.map((type) => {
        const image = captured.find((item) => item.labelType === type);
        return <div className={`label-slot ${image ? "has-image" : ""}`} key={type}>{image ? <><img src={image.previewUrl} alt={`${labelName(type)} som skal brukes`} /><div className="label-slot__top"><span>{labelName(type)}</span><button type="button" onClick={() => removeImage(image.localId)} aria-label={`Fjern ${labelName(type).toLowerCase()}`}><Trash2 /></button></div><QualityFeedback image={image} onAccept={() => acceptWarnings(image.localId)} /><label className="retake-button" aria-label={`Ta ${labelName(type).toLowerCase()} på nytt`}><RotateCcw /> Ta på nytt<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => void captureImage(type, event.target.files?.[0])} /></label></> : <label className="capture-button" aria-label={`Ta ${labelName(type).toLowerCase()}`}><Camera /><b>{preparingType === type ? "Gjør bildet klart …" : `Ta ${labelName(type).toLowerCase()}`}</b><small>{type === "front" ? "Navn, produsent og årgang" : "Opplysninger på baksiden"}</small><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={preparingType !== null} onChange={(event) => void captureImage(type, event.target.files?.[0])} /></label>}</div>;
      })}</div><div className="extra-images">{captured.filter((image) => image.labelType === "extra").map((image, index) => <div className="extra-image" key={image.localId}><img src={image.previewUrl} alt={`Ekstra etikett ${index + 1}`} /><span>Ekstra {index + 1}</span><button type="button" onClick={() => removeImage(image.localId)} aria-label={`Fjern ekstra etikett ${index + 1}`}><Trash2 /></button><QualityFeedback image={image} onAccept={() => acceptWarnings(image.localId)} /></div>)}{captured.length < MAX_LABEL_IMAGES && <label className="add-extra" aria-label="Legg til ekstra etikett"><ImagePlus /><span><b>Legg til et ekstra bilde</b><small>Hvis noe er vanskelig å lese</small></span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={preparingType !== null} onChange={(event) => void captureImage("extra", event.target.files?.[0])} /></label>}</div><div className="label-actions"><button className="text-button" type="button" onClick={scanIntent === "out" ? openInventory : openManual}>{scanIntent === "out" ? "Velg fra vinskapet" : "Registrer manuelt"}</button><button className="primary-button" type="button" disabled={!qualityReady || busy} onClick={() => void analyze()}><Sparkles /> {scanIntent === "out" ? "Finn flasken" : "Finn vinen"}</button></div></div></>}

      {mode === "analysis" && <><ScanProgress active="analysis" intent={scanIntent} origin={identificationOrigin} /><div className="scan-step analysis-progress" role="status" aria-live="polite"><LoaderCircle className="spin" /><span className="eyebrow">{isVinmonopoletIdentification ? "Vinmonopolet-lenke" : scanIntent === "out" ? "Finner flasken" : "Finner vinen"}</span><h3>{isVinmonopoletIdentification ? "Vi finner vinopplysninger" : `Vi leser etiketten${scanIntent === "add" ? "e" : ""}`}</h3><p>{isVinmonopoletIdentification ? "Dette kan ta litt tid mens vi leser produktsiden og undersøker andre relevante kilder." : "Dette kan ta litt tid. Vi jobber videre med bildene dine."}</p><ul>{isVinmonopoletIdentification ? <><li><Check /> Vinmonopolet-lenken er klar</li><li className="analysis-progress__active"><LoaderCircle className="spin" /> Leser produktsiden og sammenligner med andre nettkilder</li></> : <><li><Check /> {scanIntent === "out" ? "Bildet er klart" : "Bildene er klare"}</li><li className="analysis-progress__active"><LoaderCircle className="spin" /> {scanIntent === "out" ? "Leser etiketten og leter i vinskapet" : "Leser etikettene og finner vinopplysninger"}</li></>}<li className="analysis-progress__activity" aria-hidden="true"><span className="analysis-progress__pulse" />Arbeider fortsatt · {analysisSeconds} {analysisSeconds === 1 ? "sekund" : "sekunder"}</li></ul></div></>}

      {mode === "candidates" && identification && <><ScanProgress active="confirm" intent="add" origin={identificationOrigin} /><div className="candidate-results"><header><span className="eyebrow">{isVinmonopoletIdentification && identification.candidates.length ? "Funnet via Vinmonopolet" : identification.status === "ambiguous" ? "Flere forslag" : identification.candidates.length ? "Forslag" : "Ikke funnet"}</span><h3>{identification.candidates.length ? "Er dette riktig vin?" : "Vi klarte ikke å finne vinen"}</h3><p>{isVinmonopoletIdentification && identification.candidates.length ? "Sjekk navn, årgang og drikkeperiode før du fortsetter." : identification.candidates.length ? (identification.status === "ambiguous" ? "Velg det forslaget som stemmer best med flasken." : "Sjekk navn og årgang før du fortsetter.") : "Ta nye bilder eller registrer vinen manuelt."}</p></header>{identification.candidates.length > 0 && <div className="ai-generated-note" role="note"><Sparkles aria-hidden="true" /><span><b>AI-generert forslag</b><small>{isVinmonopoletIdentification ? "Vinmonopolet er brukt som hovedkilde. Andre nettsider kan ha supplert opplysninger som mangler." : "Opplysningene kan inneholde feil. Sammenlign dem med flasken før du velger."}</small></span></div>}{(identification.warnings.length > 0 || identification.missingInformation.length > 0) && identification.candidates.length > 0 && <div className="inline-alert"><AlertTriangle /><span>Noen opplysninger mangler eller er usikre. Sjekk detaljene før du fortsetter.</span></div>}{identification.candidates.map((candidate) => <CandidateCard key={candidate.candidateId} candidate={candidate} identification={identification} onChoose={() => chooseCandidate(candidate)} />)}<div className="candidate-actions">{isVinmonopoletIdentification ? <>{identification.candidates.length === 0 && <button className="secondary-button" type="button" onClick={returnToLabelPhotos}><Camera /> Bruk etikettbilder</button>}<button className="text-button" type="button" onClick={returnToVinmonopoletEntry}><Link2 /> Prøv en annen lenke</button></> : <><button className="secondary-button" type="button" onClick={() => setMode("labels")}><Camera /> Ta nye bilder</button><button className="text-button" type="button" onClick={openManual}>Registrer manuelt</button></>}</div></div></>}

      {mode === "inventory" && <><ScanProgress active="confirm" intent="out" /><div className="inventory-match-screen">
        <header><span className="eyebrow">Sjekk før du fortsetter</span><h3>{!showAllInventory && rankedInventory.length ? "Er dette flasken?" : "Velg flasken fra vinskapet"}</h3><p>{!showAllInventory && rankedInventory.length ? "Vi fant disse mulige treffene blant flaskene dine." : "Bare flasker som er på lager vises her."}</p></header>
        {(showAllInventory || rankedInventory.length > 3) && <label className="inventory-search"><Search aria-hidden="true" /><input type="search" value={inventoryQuery} onChange={(event) => setInventoryQuery(event.target.value)} placeholder="Søk etter vin, produsent eller årgang" aria-label="Søk blant flaskene i vinskapet" /></label>}
        {inventoryChoices.length ? <div className="inventory-match-list">{inventoryChoices.map((wine) => <button type="button" className="inventory-match-card" key={wine.vintageId} onClick={() => chooseOutWine(wine)}>
          <span className={`inventory-match-art inventory-match-art--${wine.wineType}`}>{wine.imageUrl ? <img src={wine.imageUrl} alt="" /> : <WineIcon aria-hidden="true" />}</span>
          <span><small>{wine.vintage} · {wine.availableCount} {wine.availableCount === 1 ? "flaske" : "flasker"}</small><b>{wine.name}</b><em>{wine.producer || wine.region || wine.country || "Produsent ikke oppgitt"}</em></span><ChevronRight aria-hidden="true" />
        </button>)}</div> : <div className="inventory-no-match"><Search aria-hidden="true" /><b>Ingen flasker passer søket</b><p>Prøv et annet søk eller ta et nytt etikettbilde.</p></div>}
        <div className="candidate-actions"><button className="secondary-button" type="button" onClick={() => setMode("labels")}><Camera /> Ta nytt bilde</button>{!showAllInventory && <button className="text-button" type="button" onClick={() => { setShowAllInventory(true); setInventoryQuery(""); }}>Vis alle flasker</button>}</div>
      </div></>}

      {mode === "outcome" && selectedOutWine && <><ScanProgress active="outcome" intent="out" /><div className="outcome-screen">
        <button className="back-button" type="button" disabled={busy} onClick={() => {
          if (showDrinkConfirmation) {
            setShowDrinkConfirmation(false);
            setOutError(null);
          } else if (showRemovalReasons) {
            setShowRemovalReasons(false);
            setShowRemovalBottleSelection(true);
            setOutError(null);
          } else if (showRemovalBottleSelection) {
            setShowRemovalBottleSelection(false);
            setSelectedRemovalBottleId("");
            setOutError(null);
          } else {
            setMode(known && code ? "known" : "inventory");
          }
        }}><ArrowLeft /> {showDrinkConfirmation || showRemovalBottleSelection || showRemovalReasons ? "Tilbake til valg" : "Velg en annen vin"}</button>
        <div className="outcome-wine"><span className={`inventory-match-art inventory-match-art--${selectedOutWine.wineType}`}>{selectedOutWine.imageUrl ? <img src={selectedOutWine.imageUrl} alt="" /> : <WineIcon aria-hidden="true" />}</span><span><small>{selectedOutWine.vintage}</small><b>{selectedOutWine.name}</b><em>{selectedOutWine.producer || "Produsent ikke oppgitt"}</em><strong>{selectedOutWine.availableCount} {selectedOutWine.availableCount === 1 ? "flaske" : "flasker"} på lager</strong></span></div>
        {showDrinkConfirmation ? <DrinkBottleConfirmation bottles={selectedOutWine.availableBottles} tags={tags} busy={busy} error={outError} onCancel={() => { setShowDrinkConfirmation(false); setOutError(null); }} onConfirm={drinkSelected} />
          : showRemovalBottleSelection ? <DrinkBottleConfirmation bottles={selectedOutWine.availableBottles} tags={tags} mode="remove" busy={false} error={outError} onCancel={() => { setShowRemovalBottleSelection(false); setOutError(null); }} onConfirm={(bottleId) => { setSelectedRemovalBottleId(bottleId); setShowRemovalBottleSelection(false); setShowRemovalReasons(true); setOutError(null); }} />
          : !showRemovalReasons ? <div className="outcome-choice"><header><span className="eyebrow">Siste steg</span><h3>Hva skjer med flasken?</h3><p>Velg om den skal registreres som drukket eller bare fjernes fra beholdningen.</p></header><button className="primary-button" type="button" disabled={busy} onClick={() => { setOutError(null); setShowDrinkConfirmation(true); }}><WineIcon /> Drikk flasken</button><button className="secondary-button detail-remove-button" type="button" disabled={busy} onClick={() => { setOutError(null); setShowRemovalBottleSelection(true); }}><Trash2 /> Fjern av en annen grunn</button><button className="text-button" type="button" disabled={busy} onClick={() => onOpenWine(selectedOutWine.vintageId)}>Se detaljer om vinen</button></div>
          : <form className="scan-remove-form" onSubmit={removeSelected}><div><span className="eyebrow">Fjern valgt flaske</span><h3>Hvorfor fjernes den?</h3><p>Flasken blir ikke registrert som drukket. Ingen andre flasker eller merkelapper endres.</p></div><fieldset className="remove-reason-picker"><legend>Velg en grunn</legend>{([['given_away', 'Gitt bort'], ['broken', 'Knust eller skadet'], ['other', 'Annet']] as const).map(([value, label]) => <label key={value} className={removalReason === value ? "selected" : ""}><input type="radio" name="scan-removal-reason" value={value} checked={removalReason === value} onChange={() => { setRemovalReason(value); setOutError(null); }} /><span>{label}</span></label>)}</fieldset><div className="button-row"><button className="text-button" type="button" disabled={busy} onClick={() => { setShowRemovalReasons(false); setShowRemovalBottleSelection(true); }}>Velg en annen flaske</button><button className="danger-button" disabled={busy || !selectedRemovalBottleId}>{busy ? <LoaderCircle className="spin" /> : <Trash2 />} Fjern flasken</button></div></form>}
        {outError && !showDrinkConfirmation && <p className="form-error outcome-error" role="alert"><AlertTriangle />{outError}</p>}
      </div></>}

      {mode === "form" && <>{(selectedCandidate || productSuggestion || captured.length > 0) && <ScanProgress active="confirm" intent="add" origin={identificationOrigin} />}<form className="scan-form identification-form" onSubmit={saveWine}>
        <div className="identification-form__intro"><span className="eyebrow">{selectedCandidate || productSuggestion ? "Sjekk opplysningene" : "Legg til vin"}</span><h3>{showNewerVintage && selectedCandidate ? "Kontroller den nye årgangen" : selectedCandidate || productSuggestion ? "Stemmer dette?" : "Opplysninger om vinen"}</h3><p>{showNewerVintage && selectedCandidate ? "Sjekk særlig årgang og drikkeperiode før du legger til flasken." : selectedCandidate || productSuggestion ? "Du kan endre det som ikke stemmer." : "Fyll inn det du vet. Du kan endre dette senere."}</p></div>
        {selectedCandidate && <div className="ai-generated-note" role="note"><Sparkles aria-hidden="true" /><span><b>AI-generert forslag</b><small>{isVinmonopoletIdentification ? "Vinmonopolet er brukt som hovedkilde. Kontroller opplysningene før du legger til vinen." : "Kontroller alle opplysningene mot etiketten. Tekst laget av AI vises på norsk, men kan fortsatt inneholde feil."}</small></span></div>}
        {isVinmonopoletIdentification && vinmonopoletReadout}
        {!selectedCandidate && productSuggestion && productCache && <div className="ai-generated-note" role="note"><Sparkles aria-hidden="true" /><span><b>{productCache.aiGenerated ? "Cachetreff utfylt med AI" : "Automatisk cachetreff"}</b><small>{productCache.aiGenerated && aiEnrichedLabels.length > 0 ? `AI fylte bare ut manglende felt: ${aiEnrichedLabels.join(", ")}. Eksisterende cachedata ble ikke endret.` : productCache.enrichmentAttempted ? "Vi søkte etter manglende opplysninger, men lot alle eksisterende cachedata stå urørt." : "Opplysningene kommer fra hurtiglageret og kan inneholde feil."}</small></span></div>}
        {!selectedCandidate && productSuggestion && productCache && <section className={`cache-verification ${cacheRemoved ? "cache-verification--removed" : ""}`} aria-label="Verifiser cachetreff">
          <div><b>Stemmer opplysningene med flasken?</b><p>Vurder selve forslaget før du eventuelt retter feltene nedenfor.</p></div>
          {!cacheRemoved && <div className="cache-verification__actions">
            <button className={productCache.verification.userVote === "correct" ? "selected" : ""} type="button" aria-pressed={productCache.verification.userVote === "correct"} disabled={cacheVoteBusy} onClick={() => void verifyCachedLookup("correct")}><ThumbsUp aria-hidden="true" /> Det stemmer</button>
            <button className={productCache.verification.userVote === "incorrect" ? "selected" : ""} type="button" aria-pressed={productCache.verification.userVote === "incorrect"} disabled={cacheVoteBusy} onClick={() => void verifyCachedLookup("incorrect")}><ThumbsDown aria-hidden="true" /> Det stemmer ikke</button>
          </div>}
          {cacheNeedsVerification && !cacheVoteMessage && <small>Du må velge ett av alternativene før vinen kan legges til.</small>}
          {productCache.verification.userVote && !cacheRemoved && <small>{productCache.verification.totalVotes} {productCache.verification.totalVotes === 1 ? "vurdering" : "vurderinger"} er registrert for denne cacheversjonen.</small>}
          {cacheVoteMessage && <small className="cache-verification__message" role="status">{cacheVoteMessage}</small>}
        </section>}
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
          {isVinmonopoletIdentification && selectedCandidate?.vinmonopoletPriceNok != null && <p className="vinmonopolet-price-help full-field" role="note">Dagens Vinmonopolet-pris er forhåndsutfylt som et forslag. Endre den til det du faktisk betalte.</p>}
          <RegistrationTagPicker
            tags={tags}
            selectedTagIds={selectedTagIds}
            newTagNames={newTagNames}
            onSelectedTagIdsChange={setSelectedTagIds}
            onNewTagNamesChange={setNewTagNames}
          />
          {selectedCandidate && <><label>Drikk fra<input type="month" value={form.drinkStart} onChange={(event) => setForm({ ...form, drinkStart: event.target.value })} /></label><label>Drikk til<input type="month" value={form.drinkEnd} onChange={(event) => setForm({ ...form, drinkEnd: event.target.value })} /></label></>}
        </div>
        <button className="primary-button save-wine-button" disabled={busy || cacheVoteBusy || cacheNeedsVerification || !form.name.trim()}>{busy ? <LoaderCircle className="spin" /> : <Check />} Legg til {form.count} {form.count === 1 ? "flaske" : "flasker"}</button>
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
  const servingStyle = SERVING_STYLE_COPY[candidate.servingStyle];
  const sourceIds = new Set(candidate.fieldClaims
    .filter((claim) => claim.origin === "external")
    .flatMap((claim) => claim.sourceIds));
  const sources = identification.sources.filter((source) => sourceIds.has(source.sourceId));
  const foodPairings = candidate.foodPairings.map((pairing) => FOOD_PAIRING_OPTIONS.find((option) => option.value === pairing)?.label ?? pairing);
  const hasSensoryProfile = candidate.aromas.length > 0 || candidate.flavors.length > 0 || Boolean(candidate.tastingNote);
  return <article className="candidate-card"><div className="candidate-card__heading"><span className={`confidence-badge confidence-badge--${confidence.className}`}>{confidence.label}</span><small>{candidate.vintageYear ?? "Årgang ikke funnet"}</small><h4>{candidate.name || "Navn ikke funnet"}</h4><p>{candidate.producer || "Produsent ikke funnet"}</p></div><dl><div><dt>Område</dt><dd>{[candidate.country, candidate.region, candidate.appellation].filter(Boolean).join(" · ") || "Ikke funnet"}</dd></div><div><dt>Druer</dt><dd>{candidate.grapes.join(", ") || "Ikke funnet"}</dd></div><div><dt>Flaske</dt><dd>{[candidate.alcoholPercent != null ? `${candidate.alcoholPercent} %` : null, candidate.bottleSizeMl ? `${candidate.bottleSizeMl} ml` : null].filter(Boolean).join(" · ") || "Ikke funnet"}</dd></div><div><dt>Anbefalt periode</dt><dd>{candidate.drinkFromYear && candidate.drinkToYear ? `${candidate.drinkFromYear}–${candidate.drinkToYear}` : "Ikke funnet"}</dd></div><div><dt>Oppbevaring</dt><dd>{[candidate.storageAdvice, formatTemperatureRange(candidate.storageTemperatureC)].filter((item) => item && item !== "Ikke funnet").join(" · ") || "Ikke funnet"}</dd></div><div><dt>Drikketemperatur</dt><dd>{formatTemperatureRange(candidate.servingTemperatureC)}</dd></div><div><dt>Passer til</dt><dd>{foodPairings.join(", ") || "Ikke funnet"}</dd></div><div><dt>Servering</dt><dd>{servingStyle.label}</dd></div></dl>{(sources.length > 0 || candidate.conflicts.length > 0 || hasSensoryProfile || candidate.servingAdvice) && <details className="candidate-more"><summary>Se mer om treffet</summary><p>{confidence.description}</p>{candidate.servingAdvice && <p><b>Mat og servering:</b> {candidate.servingAdvice}</p>}{candidate.aromas.length > 0 && <p><b>Lukt:</b> {candidate.aromas.join(" · ")}</p>}{candidate.flavors.length > 0 && <p><b>Smak:</b> {candidate.flavors.join(" · ")}</p>}{candidate.tastingNote && <p><b>Analyse:</b> {candidate.tastingNote}</p>}{candidate.conflicts.length > 0 && <p>Noen opplysninger spriker. Kontroller spesielt navn og årgang.</p>}{sources.length > 0 && <div className="candidate-sources"><b>Kilder</b>{sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.sourceId}>{source.title}<ExternalLink /></a>)}</div>}</details>}<button className="primary-button" type="button" onClick={onChoose}>Bruk dette forslaget <ChevronRight /></button></article>;
}
