"use client";

import {
  AlertTriangle,
  CalendarRange,
  Camera,
  ChartLine,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  Grape,
  Home,
  ImageOff,
  Info,
  LoaderCircle,
  MapPin,
  Moon,
  PackageOpen,
  PartyPopper,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Share2,
  Sparkles,
  Star,
  Sun,
  Tags,
  Thermometer,
  Trash2,
  UserRound,
  UsersRound,
  Utensils,
  WifiOff,
  Wine as WineIcon,
  WalletCards,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { prepareLabelImage } from "@/lib/image-quality";
import { formatPurchasePriceInput, isPartialPurchasePrice, isValidPurchasePrice } from "@/lib/purchase";
import { compareDrinkPriority, getDrinkStatus, type DrinkStatus } from "@/lib/wine-logic";
import {
  buildAccountingTimeline,
  filterAccountingTimeline,
  type AccountingMonth,
  type AccountingPeriod,
  type AccountingPoint,
} from "@/lib/wine-accounting";
import {
  FOOD_PAIRING_OPTIONS,
  SERVING_STYLE_COPY,
  matchesFoodFilters,
  type FoodPairing,
  type ServingStyle,
} from "@/lib/wine-profile";
import PurchaseFields, {
  defaultPurchaseDetails,
  purchaseDetailsError,
  type PurchaseDetails,
} from "./PurchaseFields";
import DrinkBottleConfirmation, { type AvailableBottle } from "./DrinkBottleConfirmation";
import WineScanDialog from "./WineScanDialog";

type Tab = "home" | "wines" | "scan" | "profile";
type InventoryTab = "available" | "consumed";
type Theme = "light" | "dark";
type WineSort = "priority" | "drinkEnd" | "name" | "producer" | "country" | "region" | "grape" | "type" | "vintageDesc" | "vintageAsc" | "countDesc" | "recent";
type BottleRemovalReason = "given_away" | "broken" | "other";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type AppUser = { id: string; email: string; displayName: string; isDemo: boolean };
type Cellar = { id: string; name: string; createdBy: string; membershipRole: string; role: string; joinedAt: string };
type Member = { id: string; email: string; displayName: string; joinedAt: string };
type Tag = { id: string; name: string; color: string; wineCount: number };
type UnpricedBottle = {
  bottleId: string;
  status: "available" | "consumed";
  purchaseDate: string;
  consumedAt: string | null;
  vintageId: string;
  vintage: string;
  name: string;
  producer: string | null;
  wineType: string;
  imageUrl: string | null;
};

type Wine = {
  vintageId: string;
  productId: string;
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
  vintage: string;
  drinkStart: string | null;
  drinkEnd: string | null;
  drinkSource: string;
  drinkConfidence: string;
  drinkExplanation: string | null;
  drinkWindowManual: boolean;
  foodPairings: FoodPairing[];
  servingStyle: ServingStyle;
  servingAdvice: string | null;
  aromas: string[];
  flavors: string[];
  tastingNote: string | null;
  storageAdvice: string | null;
  storageTemperatureMinC: number | null;
  storageTemperatureMaxC: number | null;
  servingTemperatureMinC: number | null;
  servingTemperatureMaxC: number | null;
  profileSource: string;
  availableCount: number;
  consumedCount: number;
  totalCount: number;
  latestAdded: string;
  tagIds: string[];
  availableBottles: AvailableBottle[];
};

type Consumption = {
  id: string;
  bottleId: string;
  consumedAt: string;
  rating: number | null;
  note: string | null;
  foodTags: string[];
  occasionTags: string[];
  consumedBy: string;
  vintageId: string;
  vintage: string;
  productId: string;
  name: string;
  producer: string | null;
  wineType: string;
  imageUrl: string | null;
};

type AppData = {
  user: AppUser;
  cellar: Cellar | null;
  cellars: Cellar[];
  members: Member[];
  wines: Wine[];
  consumed: Consumption[];
  tags: Tag[];
  stats: { available: number; consumed: number };
  accounting: {
    inventoryValueNokOre: number;
    consumedValueNokOre: number;
    inventoryUnpricedCount: number;
    consumedUnpricedCount: number;
    monthly: AccountingMonth[];
    unpricedBottles: UnpricedBottle[];
  };
  syncedAt?: string;
};

const ACTIVE_CELLAR_STORAGE_KEY = "vinskapet-active-cellar";

const statusCopy: Record<DrinkStatus, { label: string; short: string }> = {
  overdue: { label: "Over anbefalt periode", short: "Bør drikkes" },
  soon: { label: "Drikk snart", short: "Drikk snart" },
  ready: { label: "Klar til å drikkes", short: "Klar nå" },
  hold: { label: "Kan lagres", short: "Kan lagres" },
  unknown: { label: "Ukjent drikkeperiode", short: "Ukjent" },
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

const ratingCopy = ["", "Ikke min stil", "Helt grei", "God", "Veldig god", "En favoritt"];

function foodPairingLabel(pairing: FoodPairing): string {
  return FOOD_PAIRING_OPTIONS.find((option) => option.value === pairing)?.label ?? pairing;
}

function temperatureRange(minC: number | null, maxC: number | null): string | null {
  if (minC == null || maxC == null) return null;
  const number = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
  return minC === maxC ? `${number.format(minC)} °C` : `${number.format(minC)}–${number.format(maxC)} °C`;
}

const norwegianCollator = new Intl.Collator("nb-NO", { sensitivity: "base", numeric: true });

function compareOptionalText(left: string | null | undefined, right: string | null | undefined): number {
  const leftValue = left?.trim();
  const rightValue = right?.trim();
  if (!leftValue && !rightValue) return 0;
  if (!leftValue) return 1;
  if (!rightValue) return -1;
  return norwegianCollator.compare(leftValue, rightValue);
}

function primaryGrape(wine: Pick<Wine, "grapes">): string | null {
  return [...wine.grapes].sort(norwegianCollator.compare)[0] ?? null;
}

function compareWines(left: Wine, right: Wine, sort: WineSort): number {
  if (sort === "priority") return compareDrinkPriority(left, right);
  if (sort === "drinkEnd") return compareOptionalText(left.drinkEnd, right.drinkEnd);
  if (sort === "name") return norwegianCollator.compare(left.name, right.name);
  if (sort === "producer") return compareOptionalText(left.producer, right.producer) || norwegianCollator.compare(left.name, right.name);
  if (sort === "country") return compareOptionalText(left.country, right.country) || compareOptionalText(left.region, right.region) || norwegianCollator.compare(left.name, right.name);
  if (sort === "region") return compareOptionalText(left.region, right.region) || compareOptionalText(left.country, right.country) || norwegianCollator.compare(left.name, right.name);
  if (sort === "grape") return compareOptionalText(primaryGrape(left), primaryGrape(right)) || norwegianCollator.compare(left.name, right.name);
  if (sort === "type") return compareOptionalText(wineTypeCopy[left.wineType], wineTypeCopy[right.wineType]) || norwegianCollator.compare(left.name, right.name);
  if (sort === "vintageDesc") return norwegianCollator.compare(right.vintage, left.vintage) || norwegianCollator.compare(left.name, right.name);
  if (sort === "vintageAsc") return norwegianCollator.compare(left.vintage, right.vintage) || norwegianCollator.compare(left.name, right.name);
  if (sort === "countDesc") return right.availableCount - left.availableCount || norwegianCollator.compare(left.name, right.name);
  return right.latestAdded.localeCompare(left.latestAdded) || norwegianCollator.compare(left.name, right.name);
}

function displayDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value.endsWith("Z") || value.includes("+") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function displayPrice(priceNokOre: number): string {
  if (!priceNokOre) return "Pris ikke oppgitt";
  return new Intl.NumberFormat("nb-NO", { style: "currency", currency: "NOK" }).format(priceNokOre / 100);
}

function displayAccountingValue(valueNokOre: number): string {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    maximumFractionDigits: 0,
  }).format(valueNokOre / 100);
}

function displayCompactAccountingValue(valueNokOre: number): string {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    notation: valueNokOre >= 100_000 ? "compact" : "standard",
    maximumFractionDigits: valueNokOre >= 100_000 ? 1 : 0,
  }).format(valueNokOre / 100);
}

function displayAccountingMonth(month: string, includeYear = false): string {
  const date = new Date(`${month}-01T12:00:00`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat("nb-NO", includeYear ? { month: "short", year: "numeric" } : { month: "short" }).format(date);
}

function drinkWindow(wine: Pick<Wine, "drinkStart" | "drinkEnd">): string {
  if (!wine.drinkStart || !wine.drinkEnd) return "Ikke beregnet";
  return `${wine.drinkStart.slice(0, 4)}–${wine.drinkEnd.slice(0, 4)}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "vinvenn";
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 10) return "God morgen";
  if (hour < 17) return "God dag";
  return "God kveld";
}

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Noe gikk galt. Prøv igjen.");
  return payload;
}

function Modal({ title, onClose, children, className = "", closeDisabled = false }: { title: string; onClose: () => void; children: ReactNode; className?: string; closeDisabled?: boolean }) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => { closeDisabledRef.current = closeDisabled; }, [closeDisabled]);
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const handleKey = (event: KeyboardEvent) => event.key === "Escape" && !closeDisabledRef.current && onCloseRef.current();
    document.addEventListener("keydown", handleKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKey);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !closeDisabled && onClose()}>
      <section className={`modal-card ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button ref={closeButtonRef} className="icon-button" type="button" onClick={onClose} aria-label="Lukk" disabled={closeDisabled}>
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function WineArtwork({ wine, size = "medium" }: { wine: Pick<Wine, "name" | "imageUrl" | "wineType">; size?: "small" | "medium" | "large" }) {
  return (
    <div className={`wine-art wine-art--${size} wine-art--${wine.wineType}`}>
      {wine.imageUrl ? <Image src={wine.imageUrl} alt="" width={120} height={180} unoptimized /> : <WineIcon aria-hidden="true" />}
    </div>
  );
}

function DrinkBottleDialog({ wine, busy, error, onClose, onConfirm }: {
  wine: Wine;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (bottleId: string) => void;
}) {
  return (
    <Modal title="Bekreft drukket flaske" onClose={onClose} closeDisabled={busy} className="drink-bottle-modal">
      <div className="drink-bottle-dialog">
        <div className="drink-wine-summary">
          <WineArtwork wine={wine} size="small" />
          <span><small>{wine.vintage}</small><b>{wine.name}</b><em>{wine.producer || "Produsent ikke oppgitt"}</em></span>
        </div>
        <DrinkBottleConfirmation
          bottles={wine.availableBottles}
          busy={busy}
          error={error}
          onCancel={onClose}
          onConfirm={onConfirm}
        />
      </div>
    </Modal>
  );
}

function StatusPill({ wine }: { wine: Pick<Wine, "drinkStart" | "drinkEnd"> }) {
  const status = getDrinkStatus(wine.drinkStart, wine.drinkEnd);
  return <span className={`status-pill status-pill--${status}`}>{statusCopy[status].short}</span>;
}

function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

function WineCard({ wine, onOpen, onDrink }: { wine: Wine; onOpen: () => void; onDrink: () => void }) {
  return (
    <article className="wine-card">
      <button className="wine-card__main" type="button" onClick={onOpen} aria-label={`Se ${wine.name} ${wine.vintage}`}>
        <WineArtwork wine={wine} />
        <span className="wine-card__copy">
          <span className="eyebrow">{wineTypeCopy[wine.wineType] ?? "Vin"} · {wine.vintage}</span>
          <strong>{wine.name}</strong>
          <span>{wine.producer || wine.region || wine.country || "Produsent ikke oppgitt"}</span>
          <span className="wine-card__meta"><StatusPill wine={wine} /><span>{drinkWindow(wine)}</span></span>
        </span>
        <span className="bottle-count" aria-label={`${wine.availableCount} flasker`}><b>{wine.availableCount}</b><small>fl.</small></span>
      </button>
      <div className="wine-card__actions">
        <button type="button" className="text-button" onClick={onOpen}>Detaljer</button>
        <button type="button" className="secondary-button secondary-button--compact" onClick={onDrink} disabled={wine.availableCount < 1}>
          <WineIcon aria-hidden="true" /> Drikk én
        </button>
      </div>
    </article>
  );
}

export default function VinskapetApp() {
  const [data, setData] = useState<AppData | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [inventoryTab, setInventoryTab] = useState<InventoryTab>("available");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === "undefined") return "light";
    const savedTheme = window.localStorage.getItem("vinskapet-theme");
    if (savedTheme === "dark" || savedTheme === "light") return savedTheme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const [detailWine, setDetailWine] = useState<Wine | null>(null);
  const [detailConsumption, setDetailConsumption] = useState<Consumption | null>(null);
  const [ratingItem, setRatingItem] = useState<Consumption | null>(null);
  const [drinkTargetVintageId, setDrinkTargetVintageId] = useState<string | null>(null);
  const [drinkBusy, setDrinkBusy] = useState(false);
  const [drinkError, setDrinkError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [newCellarOpen, setNewCellarOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; undoId?: string } | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const activeCellarIdRef = useRef<string | null>(null);
  const loadSequenceRef = useRef(0);
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  const load = useCallback(async (quiet = false, requestedCellarId?: string | null) => {
    const sequence = ++loadSequenceRef.current;
    if (quiet) setSyncing(true); else setLoading(true);
    try {
      const savedCellarId = typeof window !== "undefined" ? window.localStorage.getItem(ACTIVE_CELLAR_STORAGE_KEY) : null;
      const cellarId = requestedCellarId ?? activeCellarIdRef.current ?? savedCellarId;
      if (requestedCellarId) {
        activeCellarIdRef.current = requestedCellarId;
        window.localStorage.setItem(ACTIVE_CELLAR_STORAGE_KEY, requestedCellarId);
      }
      const url = cellarId ? `/api/bootstrap?cellar=${encodeURIComponent(cellarId)}` : "/api/bootstrap";
      const next = await parseResponse<AppData>(await fetch(url, { cache: "no-store" }));
      if (sequence !== loadSequenceRef.current) return;
      activeCellarIdRef.current = next.cellar?.id ?? null;
      if (next.cellar) window.localStorage.setItem(ACTIVE_CELLAR_STORAGE_KEY, next.cellar.id);
      else window.localStorage.removeItem(ACTIVE_CELLAR_STORAGE_KEY);
      setData(next);
      setError(null);
    } catch (caught) {
      if (sequence !== loadSequenceRef.current) return;
      setError(caught instanceof Error ? caught.message : "Kunne ikke hente vinskapet.");
    } finally {
      if (sequence === loadSequenceRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, []);

  const switchCellar = useCallback(async (cellarId: string, announce = true) => {
    if (!cellarId || cellarId === data?.cellar?.id) return;
    const cellarName = data?.cellars.find((cellar) => cellar.id === cellarId)?.name;
    setDetailWine(null);
    setDetailConsumption(null);
    setRatingItem(null);
    setDrinkTargetVintageId(null);
    setDrinkBusy(false);
    setDrinkError(null);
    setScannerOpen(false);
    await load(true, cellarId);
    if (announce) setToast({ message: cellarName ? `Byttet til ${cellarName}.` : "Vinskapet er åpnet." });
  }, [data?.cellar?.id, data?.cellars, load]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#141014" : "#6e1738");
  }, [theme]);

  const chooseTheme = useCallback((nextTheme: Theme) => {
    setTheme(nextTheme);
    window.localStorage.setItem("vinskapet-theme", nextTheme);
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
    const updateNetwork = () => setOffline(!navigator.onLine);
    window.addEventListener("online", updateNetwork);
    window.addEventListener("offline", updateNetwork);
    const onVisible = () => document.visibilityState === "visible" && void load(true);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(() => document.visibilityState === "visible" && void load(true), 30_000);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }
    return () => {
      window.removeEventListener("online", updateNetwork);
      window.removeEventListener("offline", updateNetwork);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [load]);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const isStandalone = () => displayMode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const clearInstallPrompt = () => {
      installPromptRef.current = null;
      setCanInstall(false);
    };
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (isStandalone()) return;
      installPromptRef.current = event as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    const onDisplayModeChange = () => {
      if (isStandalone()) clearInstallPrompt();
    };

    if (isStandalone()) clearInstallPrompt();
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", clearInstallPrompt);
    displayMode.addEventListener("change", onDisplayModeChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", clearInstallPrompt);
      displayMode.removeEventListener("change", onDisplayModeChange);
      installPromptRef.current = null;
    };
  }, []);

  const installApp = useCallback(async () => {
    const installPrompt = installPromptRef.current;
    if (!installPrompt) return;
    installPromptRef.current = null;
    setCanInstall(false);
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      // The prompt may become invalid if the browser changes installation state.
    }
  }, []);

  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (!invite) return;
    void (async () => {
      try {
        const result = await parseResponse<{ cellarId: string }>(await fetch("/api/actions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "acceptInvite", token: invite }),
        }));
        window.history.replaceState({}, "", "/");
        setToast({ message: "Du er nå med i det delte vinskapet." });
        await load(true, result.cellarId);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Invitasjonen kunne ikke brukes.");
      }
    })();
  }, [data, load]);

  const action = useCallback(async <T,>(payload: Record<string, unknown>): Promise<T> => {
    if (offline) throw new Error("Du er frakoblet. Koble til nett og prøv igjen.");
    return parseResponse<T>(await fetch("/api/actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, cellarId: data?.cellar?.id }),
    }));
  }, [data?.cellar?.id, offline]);

  const requestDrink = useCallback((wine: Wine) => {
    setDrinkError(null);
    setDrinkTargetVintageId(wine.vintageId);
  }, []);

  const drinkWine = useCallback(async (wine: Wine, bottleId: string) => {
    try {
      const result = await action<{ consumptionId: string; bottleId: string }>({ action: "drinkOne", vintageId: wine.vintageId, bottleId });
      const consumed: Consumption = {
        id: result.consumptionId,
        bottleId: result.bottleId,
        consumedAt: new Date().toISOString(),
        rating: null,
        note: null,
        foodTags: [],
        occasionTags: [],
        consumedBy: data?.user.displayName ?? "Deg",
        vintageId: wine.vintageId,
        vintage: wine.vintage,
        productId: wine.productId,
        name: wine.name,
        producer: wine.producer,
        wineType: wine.wineType,
        imageUrl: wine.imageUrl,
      };
      setScannerOpen(false);
      setDetailWine(null);
      setDetailConsumption(null);
      setDrinkTargetVintageId(null);
      setDrinkError(null);
      setRatingItem(consumed);
      setToast({ message: `${wine.name} er registrert som drukket.`, undoId: result.consumptionId });
      await load(true);
      return { ok: true as const };
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Flasken kunne ikke registreres.";
      await load(true);
      return { ok: false as const, message };
    }
  }, [action, data, load]);

  const confirmDrink = useCallback(async (wine: Wine, bottleId: string) => {
    if (drinkBusy) return;
    setDrinkBusy(true);
    setDrinkError(null);
    const result = await drinkWine(wine, bottleId);
    if (!result.ok) setDrinkError(result.message);
    setDrinkBusy(false);
  }, [drinkBusy, drinkWine]);

  const undo = useCallback(async (consumptionId: string) => {
    try {
      await action({ action: "undoConsumption", consumptionId });
      if (detailConsumption?.id === consumptionId) {
        setDetailWine(null);
        setDetailConsumption(null);
      }
      setRatingItem(null);
      setToast({ message: "Flasken er tilbake på lager." });
      await load(true);
    } catch (caught) {
      setToast({ message: caught instanceof Error ? caught.message : "Kunne ikke angre." });
    }
  }, [action, detailConsumption, load]);

  if (loading && !data) {
    return (
      <main className="loading-screen" role="status" aria-live="polite">
        <div className="brand-mark"><WineIcon aria-hidden="true" /></div>
        <p>Åpner vinskapet</p>
        <span className="loading-bar"><i /></span>
      </main>
    );
  }

  if (!data) {
    const unauthenticated = error === "Du må logge inn.";
    return (
      <main className="welcome-screen">
        <div className="welcome-card">
          <div className="brand-lockup"><span className="brand-mark"><WineIcon aria-hidden="true" /></span><b>Vinskapet</b></div>
          <span className="welcome-kicker">Vinskapet ditt</span>
          <h1>{unauthenticated ? "Logg inn for å fortsette" : "Vi fikk ikke åpnet vinskapet"}</h1>
          <p>{unauthenticated ? "Logg inn for å se og bruke vinskapene dine." : error}</p>
          {unauthenticated ? (
            <a className="primary-button" href="/signin-with-chatgpt?return_to=%2F">Logg inn</a>
          ) : (
            <button className="primary-button" type="button" onClick={() => void load()}><RefreshCw aria-hidden="true" /> Prøv igjen</button>
          )}
        </div>
      </main>
    );
  }

  if (!data.cellar) {
    return <CreateCellar user={data.user} action={action} onDone={(cellarId) => void load(false, cellarId)} />;
  }

  const drinkTarget = drinkTargetVintageId
    ? data.wines.find((wine) => wine.vintageId === drinkTargetVintageId) ?? null
    : null;
  const closeDrink = () => {
    if (drinkBusy) return;
    setDrinkTargetVintageId(null);
    setDrinkError(null);
  };
  const openScanner = () => setScannerOpen(true);
  const openWine = (wine: Wine) => {
    setDetailConsumption(null);
    setDetailWine(wine);
  };
  const openConsumption = (item: Consumption) => {
    const wine = data.wines.find((candidate) => candidate.vintageId === item.vintageId);
    if (!wine) {
      setRatingItem(item);
      return;
    }
    setRatingItem(null);
    setDetailConsumption(item);
    setDetailWine(wine);
  };
  const openRating = (item: Consumption) => {
    setRatingItem(item);
  };
  const navItems: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    { id: "home", label: "Hjem", icon: <Home aria-hidden="true" /> },
    { id: "wines", label: "Viner", icon: <WineIcon aria-hidden="true" /> },
    { id: "scan", label: "Skann", icon: <ScanLine aria-hidden="true" /> },
    { id: "profile", label: "Profil", icon: <UserRound aria-hidden="true" /> },
  ];

  const selectTab = (next: Tab) => {
    if (next === "scan") openScanner(); else setTab(next);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Hopp til innhold</a>
      <aside className="desktop-sidebar" aria-label="Hovednavigasjon">
        <div className="brand-lockup"><span className="brand-mark"><WineIcon aria-hidden="true" /></span><b>Vinskapet</b></div>
        <CellarSelector data={data} onSelect={(cellarId) => void switchCellar(cellarId)} disabled={syncing} />
        <button className="sidebar-scan-action" type="button" onClick={openScanner}>
          <span className="sidebar-scan-action__icon"><ScanLine aria-hidden="true" /></span>
          <span className="sidebar-scan-action__copy"><b>Skann flaske</b><small>Legg til, drikk eller fjern</small></span>
          <ChevronRight aria-hidden="true" />
        </button>
        <nav aria-label="Hovedmeny">
          {navItems.filter((item) => item.id !== "scan").map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => selectTab(item.id)}>
              {item.icon}<span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="avatar">{data.user.displayName.slice(0, 1).toUpperCase()}</span>
          <span><b>{data.user.displayName}</b><small>{data.user.email}</small></span>
        </div>
      </aside>

      <div className="app-column">
        {offline && <div className="offline-banner" role="status"><WifiOff aria-hidden="true" /> Du er frakoblet. Innholdet kan være utdatert.</div>}
        <header className="mobile-topbar">
          <div className="mobile-cellar-context">
            <span className="brand-mark"><WineIcon aria-hidden="true" /></span>
            <CellarSelector data={data} onSelect={(cellarId) => void switchCellar(cellarId)} disabled={syncing} compact />
          </div>
          <div className="topbar-actions">
            <button className="icon-button" type="button" onClick={() => chooseTheme(theme === "light" ? "dark" : "light")} aria-label={theme === "light" ? "Bruk mørkt tema" : "Bruk lyst tema"}>
              {theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </button>
            <button className="icon-button" type="button" onClick={() => void load(true)} aria-label="Oppdater vinskapet">
              <RefreshCw className={syncing ? "spin" : ""} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main id="main-content" className="main-content">
          {tab === "home" && <HomeScreen data={data} onScan={openScanner} onOpen={openWine} onDrink={requestDrink} />}
          {tab === "wines" && (
            <InventoryScreen
              data={data}
              inventoryTab={inventoryTab}
              setInventoryTab={setInventoryTab}
              onOpen={openWine}
              onOpenConsumed={openConsumption}
              onDrink={requestDrink}
              onScan={openScanner}
            />
          )}
          {tab === "profile" && (
            <ProfileScreen
              data={data}
              action={action}
              refresh={load}
              theme={theme}
              setTheme={chooseTheme}
              canInstall={canInstall}
              onInstall={installApp}
              onSwitch={switchCellar}
              onCreate={() => setNewCellarOpen(true)}
              switching={syncing}
            />
          )}
        </main>

        <nav className="mobile-nav" aria-label="Hovednavigasjon">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${tab === item.id ? "active" : ""} ${item.id === "scan" ? "scan-nav" : ""}`}
              onClick={() => selectTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
            >
              <span>{item.icon}</span><small>{item.label}</small>
            </button>
          ))}
        </nav>
      </div>

      {detailWine && !ratingItem && !drinkTarget && (
        <WineDetail
          wine={data.wines.find((wine) => wine.vintageId === detailWine.vintageId) ?? detailWine}
          cellarId={data.cellar?.id ?? ""}
          tags={data.tags}
          action={action}
          refresh={load}
          consumption={detailConsumption ? data.consumed.find((item) => item.id === detailConsumption.id) ?? null : null}
          onClose={() => { setDetailWine(null); setDetailConsumption(null); }}
          onDrink={requestDrink}
          onRate={openRating}
        />
      )}
      {drinkTarget && !ratingItem && (
        <DrinkBottleDialog
          wine={drinkTarget}
          busy={drinkBusy}
          error={drinkError}
          onClose={closeDrink}
          onConfirm={(bottleId) => void confirmDrink(drinkTarget, bottleId)}
        />
      )}
      {ratingItem && <RatingDialog item={ratingItem} action={action} refresh={load} onClose={() => setRatingItem(null)} />}
      {newCellarOpen && (
        <NewCellarDialog
          user={data.user}
          action={action}
          onClose={() => setNewCellarOpen(false)}
          onCreated={(cellarId) => {
            setNewCellarOpen(false);
            void switchCellar(cellarId, false);
            setToast({ message: "Det nye vinskapet er klart." });
          }}
        />
      )}
      {scannerOpen && (
        <WineScanDialog
          cellarId={data.cellar.id}
          wines={data.wines}
          action={action}
          refresh={load}
          onClose={() => setScannerOpen(false)}
          onOpenWine={(vintageId) => {
            const wine = data.wines.find((item) => item.vintageId === vintageId);
            if (wine) { setScannerOpen(false); openWine(wine); }
          }}
          onDrink={async (vintageId, bottleId) => {
            const wine = data.wines.find((item) => item.vintageId === vintageId);
            if (!wine) throw new Error("Vinen finnes ikke lenger i vinskapet.");
            const result = await drinkWine(wine, bottleId);
            if (!result.ok) throw new Error(result.message);
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <CircleCheck aria-hidden="true" /><span>{toast.message}</span>
          {toast.undoId && <button type="button" onClick={() => void undo(toast.undoId!)}><RotateCcw aria-hidden="true" /> Angre</button>}
          <button className="toast-close" type="button" aria-label="Lukk melding" onClick={() => setToast(null)}><X aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

function CellarSelector({ data, onSelect, disabled, compact = false }: { data: AppData; onSelect: (cellarId: string) => void; disabled?: boolean; compact?: boolean }) {
  return (
    <label className={`cellar-selector ${compact ? "cellar-selector--compact" : ""}`}>
      <span>{compact ? "Aktivt vinskap" : "Dine vinskap"}</span>
      <span className="cellar-selector__control">
        <select
          value={data.cellar?.id ?? ""}
          onChange={(event) => onSelect(event.target.value)}
          disabled={disabled}
          aria-label="Velg aktivt vinskap"
        >
          {data.cellars.map((cellar) => (
            <option key={cellar.id} value={cellar.id}>{cellar.name} · {cellar.role === "owner" ? "Eier" : "Delt"}</option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
  );
}

function CreateCellar({ user, action, onDone }: { user: AppUser; action: <T>(payload: Record<string, unknown>) => Promise<T>; onDone: (cellarId: string) => void }) {
  const [name, setName] = useState(`${firstName(user.displayName)}s vinskap`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      const result = await action<{ cellarId: string }>({ action: "createCellar", name });
      onDone(result.cellarId);
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Kunne ikke opprette vinskapet."); }
    finally { setBusy(false); }
  };
  return (
    <main className="welcome-screen">
      <form className="welcome-card" onSubmit={submit}>
        <div className="brand-lockup"><span className="brand-mark"><WineIcon aria-hidden="true" /></span><b>Vinskapet</b></div>
        <span className="welcome-kicker">Velkommen, {firstName(user.displayName)}</span>
        <h1>Gi husstandens vinskap et navn</h1>
        <p>Du kan invitere de andre hjemme så snart skapet er opprettet.</p>
        <label>Navn på vinskapet<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
        {error && <p className="form-error"><AlertTriangle aria-hidden="true" />{error}</p>}
        <button className="primary-button" disabled={busy || !name.trim()}>{busy ? <LoaderCircle className="spin" /> : <ChevronRight />} Opprett vinskap</button>
      </form>
    </main>
  );
}

function NewCellarDialog({ user, action, onCreated, onClose }: { user: AppUser; action: <T>(payload: Record<string, unknown>) => Promise<T>; onCreated: (cellarId: string) => void; onClose: () => void }) {
  const [name, setName] = useState(`${firstName(user.displayName)}s nye vinskap`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      const result = await action<{ cellarId: string }>({ action: "createCellar", name });
      onCreated(result.cellarId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke opprette vinskapet.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Opprett nytt vinskap" onClose={onClose} className="new-cellar-modal">
      <form className="new-cellar-form" onSubmit={submit}>
        <p>Det nye vinskapet holdes adskilt fra de andre. Du kan invitere medlemmer etterpå.</p>
        <label>Navn på vinskapet<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
        {error && <p className="form-error"><AlertTriangle aria-hidden="true" />{error}</p>}
        <div className="button-row">
          <button className="secondary-button" type="button" onClick={onClose}>Avbryt</button>
          <button className="primary-button" disabled={busy || !name.trim()}>{busy ? <LoaderCircle className="spin" /> : <Plus />} Opprett vinskap</button>
        </div>
      </form>
    </Modal>
  );
}

function HomeScreen({ data, onScan, onOpen, onDrink }: { data: AppData; onScan: () => void; onOpen: (wine: Wine) => void; onDrink: (wine: Wine) => void }) {
  const available = data.wines.filter((wine) => wine.availableCount > 0).sort(compareDrinkPriority);
  const overdue = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "overdue");
  const soon = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "soon");
  const ready = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "ready");
  const overdueBottles = overdue.reduce((total, wine) => total + wine.availableCount, 0);
  const soonBottles = soon.reduce((total, wine) => total + wine.availableCount, 0);
  const readyBottles = ready.reduce((total, wine) => total + wine.availableCount, 0);
  const focus = [...overdue, ...soon, ...ready].slice(0, 4);
  const recent = [...available].sort((a, b) => b.latestAdded.localeCompare(a.latestAdded)).slice(0, 4);

  return (
    <div className="page home-page">
      <section className="home-hero">
        <div>
          <span className="eyebrow">{data.cellar?.name}</span>
          <h1>{greeting()}, {firstName(data.user.displayName)}</h1>
          <p>{focus.length ? `${focus.length} ${focus.length === 1 ? "vin fortjener" : "viner fortjener"} oppmerksomheten din nå.` : "Vinskapet er i fin balanse akkurat nå."}</p>
        </div>
        <button className="hero-scan-button" type="button" onClick={onScan}>
          <span><ScanLine aria-hidden="true" /></span><b>Skann flaske</b><small>Legg til, drikk eller fjern</small>
        </button>
      </section>

      <section className="stat-grid" aria-label="Oversikt">
        <div className="stat-card"><WineIcon aria-hidden="true" /><span><b>{data.stats.available}</b><small>flasker totalt</small></span></div>
        <div className="stat-card" aria-label={`${overdueBottles} flasker der anbefalt drikkeperiode er passert`}><AlertTriangle aria-hidden="true" /><span><b>{overdueBottles}</b><small>anbefalt periode passert</small></span></div>
        <div className="stat-card" aria-label={`${soonBottles} flasker som bør drikkes innen seks måneder`}><Clock3 aria-hidden="true" /><span><b>{soonBottles}</b><small>drikk innen 6 mnd.</small></span></div>
        <div className="stat-card"><Sparkles aria-hidden="true" /><span><b>{readyBottles}</b><small>klare nå</small></span></div>
        <div className="stat-card" aria-label={`${data.stats.consumed} flasker registrert som drukket`}><CircleCheck aria-hidden="true" /><span><b>{data.stats.consumed}</b><small>drukket</small></span></div>
      </section>

      <section className="content-section">
        <div className="section-heading"><div><span className="eyebrow">Din neste flaske</span><h2>Verdt å åpne nå</h2></div></div>
        {focus.length ? (
          <div className="priority-grid">
            {focus.map((wine, index) => (
              <article className={`priority-card priority-card--${getDrinkStatus(wine.drinkStart, wine.drinkEnd)}`} key={wine.vintageId}>
                {index === 0 && <span className="recommendation"><Sparkles aria-hidden="true" /> Førstevalg</span>}
                <WineArtwork wine={wine} size="large" />
                <div className="priority-card__copy">
                  <StatusPill wine={wine} />
                  <span className="eyebrow">{wine.vintage} · {wine.region || wine.country || wineTypeCopy[wine.wineType]}</span>
                  <h3>{wine.name}</h3>
                  <p>{wine.producer || "Produsent ikke oppgitt"}</p>
                  <div className="priority-card__footer"><span><CalendarRange aria-hidden="true" /> {drinkWindow(wine)}</span><b>{wine.availableCount} fl.</b></div>
                  <div className="button-row"><button className="secondary-button" onClick={() => onOpen(wine)}>Se detaljer</button><button className="primary-button" onClick={() => onDrink(wine)}>Drikk én</button></div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={<WineIcon />} title="Ingen flasker krever oppmerksomhet" text="Skann en flaske for å få en personlig prioritert oversikt." action={<button className="primary-button" onClick={onScan}><ScanLine /> Skann første flaske</button>} />
        )}
      </section>

      <section className="content-section">
        <div className="section-heading"><div><span className="eyebrow">Sist i hyllen</span><h2>Nylig lagt til</h2></div></div>
        <div className="recent-row">
          {recent.map((wine) => (
            <button className="recent-card" key={wine.vintageId} onClick={() => onOpen(wine)}>
              <WineArtwork wine={wine} size="small" /><span><b>{wine.name}</b><small>{wine.vintage} · {wine.availableCount} fl.</small></span><ChevronRight aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function InventoryScreen({ data, inventoryTab, setInventoryTab, onOpen, onOpenConsumed, onDrink, onScan }: {
  data: AppData; inventoryTab: InventoryTab; setInventoryTab: (tab: InventoryTab) => void; onOpen: (wine: Wine) => void;
  onOpenConsumed: (item: Consumption) => void; onDrink: (wine: Wine) => void; onScan: () => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [country, setCountry] = useState("all");
  const [region, setRegion] = useState("all");
  const [grape, setGrape] = useState("all");
  const [tag, setTag] = useState("all");
  const [foodPairings, setFoodPairings] = useState<FoodPairing[]>([]);
  const [withoutFood, setWithoutFood] = useState(false);
  const [sort, setSort] = useState<WineSort>("priority");
  const availableWines = useMemo(() => data.wines.filter((wine) => wine.availableCount > 0), [data.wines]);
  const countries = useMemo(() => [...new Set(availableWines.map((wine) => wine.country).filter((value): value is string => Boolean(value)))].sort(norwegianCollator.compare), [availableWines]);
  const regions = useMemo(() => [...new Set(availableWines.filter((wine) => country === "all" || wine.country === country).map((wine) => wine.region).filter((value): value is string => Boolean(value)))].sort(norwegianCollator.compare), [availableWines, country]);
  const grapes = useMemo(() => [...new Set(availableWines.flatMap((wine) => wine.grapes).filter(Boolean))].sort(norwegianCollator.compare), [availableWines]);
  const availableFoodOptions = useMemo(
    () => FOOD_PAIRING_OPTIONS.filter((option) => availableWines.some((wine) => wine.foodPairings.includes(option.value))),
    [availableWines],
  );
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("nb-NO");
    return availableWines
      .filter((wine) => !normalized || `${wine.name} ${wine.producer ?? ""} ${wine.country ?? ""} ${wine.region ?? ""} ${wine.grapes.join(" ")} ${wine.aromas.join(" ")} ${wine.flavors.join(" ")} ${wine.tastingNote ?? ""} ${wine.foodPairings.map(foodPairingLabel).join(" ")}`.toLocaleLowerCase("nb-NO").includes(normalized))
      .filter((wine) => type === "all" || wine.wineType === type)
      .filter((wine) => country === "all" || wine.country === country)
      .filter((wine) => region === "all" || wine.region === region)
      .filter((wine) => grape === "all" || wine.grapes.includes(grape))
      .filter((wine) => tag === "all" || wine.tagIds.includes(tag))
      .filter((wine) => status === "all" || getDrinkStatus(wine.drinkStart, wine.drinkEnd) === status)
      .filter((wine) => matchesFoodFilters(wine.foodPairings, wine.servingStyle, foodPairings, withoutFood))
      .sort((left, right) => compareWines(left, right, sort));
  }, [availableWines, country, foodPairings, grape, query, region, sort, status, tag, type, withoutFood]);
  const consumed = data.consumed.filter((item) => !query || `${item.name} ${item.producer ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  const hasActiveFilters = Boolean(query) || status !== "all" || type !== "all" || country !== "all" || region !== "all" || grape !== "all" || tag !== "all" || foodPairings.length > 0 || withoutFood;
  const resetFilters = () => { setQuery(""); setStatus("all"); setType("all"); setCountry("all"); setRegion("all"); setGrape("all"); setTag("all"); setFoodPairings([]); setWithoutFood(false); };
  const toggleFoodPairing = (pairing: FoodPairing) => setFoodPairings((current) => current.includes(pairing)
    ? current.filter((item) => item !== pairing)
    : [...current, pairing]);

  return (
    <div className="page inventory-page">
      <header className="page-heading"><div><span className="eyebrow">{data.cellar?.name}</span><h1>Viner</h1><p>Finn det du har – og det du likte.</p></div><button className="primary-button desktop-only" onClick={onScan}><ScanLine /> Skann flaske</button></header>
      <div className="segmented" role="tablist" aria-label="Vinoversikt">
        <button role="tab" aria-selected={inventoryTab === "available"} className={inventoryTab === "available" ? "active" : ""} onClick={() => setInventoryTab("available")}>På lager <span>{data.stats.available}</span></button>
        <button role="tab" aria-selected={inventoryTab === "consumed"} className={inventoryTab === "consumed" ? "active" : ""} onClick={() => setInventoryTab("consumed")}>Drukket <span>{data.stats.consumed}</span></button>
      </div>
      <div className="search-field"><Search aria-hidden="true" /><input type="search" placeholder={inventoryTab === "available" ? "Søk etter vin, produsent, land, region eller drue" : "Søk etter vin eller produsent"} value={query} onChange={(event) => setQuery(event.target.value)} aria-label={inventoryTab === "available" ? "Søk etter vin, produsent, land, region eller drue" : "Søk etter vin eller produsent"} /></div>

      {inventoryTab === "available" ? (
        <>
          <div className="filter-row">
            <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Alle statuser</option>{Object.entries(statusCopy).map(([value, copy]) => <option key={value} value={value}>{copy.label}</option>)}</select><ChevronDown /></label>
            <label>Type<select value={type} onChange={(event) => setType(event.target.value)}><option value="all">Alle typer</option>{Object.entries(wineTypeCopy).map(([value, copy]) => <option key={value} value={value}>{copy}</option>)}</select><ChevronDown /></label>
            <label>Land<select value={country} onChange={(event) => { setCountry(event.target.value); setRegion("all"); }}><option value="all">Alle land</option>{countries.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown /></label>
            <label>Region<select value={region} onChange={(event) => setRegion(event.target.value)}><option value="all">Alle regioner</option>{regions.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown /></label>
            <label>Drue<select value={grape} onChange={(event) => setGrape(event.target.value)}><option value="all">Alle druer</option>{grapes.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown /></label>
            <label>Merkelapp<select value={tag} onChange={(event) => setTag(event.target.value)}><option value="all">Alle merkelapper</option>{data.tags.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><ChevronDown /></label>
            <label>Sorter<select value={sort} onChange={(event) => setSort(event.target.value as WineSort)}><option value="priority">Anbefalt rekkefølge</option><option value="drinkEnd">Siste drikkeår</option><option value="name">Navn A–Å</option><option value="producer">Produsent A–Å</option><option value="country">Land A–Å</option><option value="region">Region A–Å</option><option value="grape">Drue A–Å</option><option value="type">Vintype A–Å</option><option value="vintageDesc">Årgang – nyeste først</option><option value="vintageAsc">Årgang – eldste først</option><option value="countDesc">Flest flasker</option><option value="recent">Nylig registrert</option></select><ChevronDown /></label>
          </div>
          {(availableFoodOptions.length > 0 || availableWines.some((wine) => wine.servingStyle === "without_food" || wine.servingStyle === "with_or_without_food")) && <fieldset className="food-filter">
            <legend><Utensils aria-hidden="true" /> Mat og servering</legend>
            <p>Velg gjerne flere. Vinen må passe til alle valgte kategorier.</p>
            <div>
              {availableFoodOptions.map((option) => <button type="button" key={option.value} className={foodPairings.includes(option.value) ? "selected" : ""} aria-pressed={foodPairings.includes(option.value)} onClick={() => toggleFoodPairing(option.value)}>{foodPairings.includes(option.value) && <Check aria-hidden="true" />}{option.label}</button>)}
              <button type="button" className={`without-food-filter ${withoutFood ? "selected" : ""}`} aria-pressed={withoutFood} onClick={() => setWithoutFood((current) => !current)}>{withoutFood && <Check aria-hidden="true" />} Fin uten mat</button>
            </div>
          </fieldset>}
          <div className="result-summary"><p className="result-count">{filtered.length} {filtered.length === 1 ? "vin" : "viner"}</p>{hasActiveFilters && <button className="text-button" type="button" onClick={resetFilters}><RotateCcw /> Nullstill filtre</button>}</div>
          {filtered.length ? <div className="wine-list">{filtered.map((wine) => <WineCard key={wine.vintageId} wine={wine} onOpen={() => onOpen(wine)} onDrink={() => onDrink(wine)} />)}</div> : <EmptyState icon={<PackageOpen />} title="Ingen viner passer filtrene" text="Juster søket eller nullstill filtrene." action={<button className="secondary-button" onClick={resetFilters}>Nullstill filtre</button>} />}
        </>
      ) : (
        <>
          <div className="history-hint"><Info aria-hidden="true" /><span><b>{consumed.filter((item) => !item.rating).length} uvurderte viner</b><small>Legg til en vurdering når det passer.</small></span></div>
          {consumed.length ? <div className="history-list">{consumed.map((item) => (
            <button className="history-card" key={item.id} onClick={() => onOpenConsumed(item)} aria-label={`Se detaljer og vurdering for ${item.name} ${item.vintage}, ${item.rating ? `${item.rating} av 5 stjerner` : "ikke vurdert"}`}>
              <WineArtwork wine={{ ...item, name: item.name }} size="small" />
              <span className="history-card__copy"><small>{displayDate(item.consumedAt)} · {item.consumedBy}</small><b>{item.name}</b><span>{item.vintage} · {item.producer || wineTypeCopy[item.wineType]}</span></span>
              <span className="history-rating">{item.rating ? <>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={index < item.rating! ? "filled" : ""} />)}</> : <em>Vurder</em>}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          ))}</div> : <EmptyState icon={<WineIcon />} title="Ingen drukne viner ennå" text="Når dere åpner en flaske, blir historikken samlet her." />}
        </>
      )}
    </div>
  );
}

const accountingPeriodOptions: Array<{ value: AccountingPeriod; label: string; shortLabel: string }> = [
  { value: "all", label: "Hele perioden", shortLabel: "hele perioden" },
  { value: "year", label: "Dette året", shortLabel: "dette året" },
  { value: "6m", label: "Siste 6 måneder", shortLabel: "siste 6 måneder" },
  { value: "12m", label: "Siste 12 måneder", shortLabel: "siste 12 måneder" },
  { value: "3y", label: "Siste 3 år", shortLabel: "siste 3 år" },
];

function AccountingChart({ points }: { points: AccountingPoint[] }) {
  const width = 720;
  const height = 278;
  const plot = { left: 64, right: 18, top: 18, bottom: 48 };
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const maximum = Math.max(1, ...points.flatMap((point) => [point.inventoryValueNokOre, point.consumedValueNokOre]));
  const x = (index: number) => plot.left + (points.length === 1 ? plotWidth / 2 : index / (points.length - 1) * plotWidth);
  const y = (value: number) => plot.top + plotHeight - value / maximum * plotHeight;
  const line = (key: "inventoryValueNokOre" | "consumedValueNokOre") => points.map((point, index) => `${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");
  const ticks = [1, 0.5, 0];
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const showDots = points.length <= 18;
  const hasValue = maximum > 1;

  if (!hasValue) {
    return <div className="accounting-chart-empty"><ChartLine aria-hidden="true" /><b>Grafen fylles når priser registreres</b><p>Legg inn kjøpspris på nye flasker for å følge verdien måned for måned.</p></div>;
  }

  return (
    <div className="accounting-chart-wrap">
      <svg className="accounting-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Linjegraf med lagerverdi ved månedsslutt og verdien av vin drukket hver måned">
        {ticks.map((tick) => {
          const tickY = y(maximum * tick);
          return <g key={tick}><line className="accounting-chart__grid" x1={plot.left} x2={width - plot.right} y1={tickY} y2={tickY} /><text className="accounting-chart__axis" x={plot.left - 10} y={tickY + 4} textAnchor="end">{displayCompactAccountingValue(maximum * tick)}</text></g>;
        })}
        <polyline className="accounting-chart__line accounting-chart__line--inventory" points={line("inventoryValueNokOre")} />
        <polyline className="accounting-chart__line accounting-chart__line--consumed" points={line("consumedValueNokOre")} />
        {showDots && points.map((point, index) => <g key={point.month}>
          <circle className="accounting-chart__dot accounting-chart__dot--inventory" cx={x(index)} cy={y(point.inventoryValueNokOre)} r="4"><title>{`${displayAccountingMonth(point.month, true)}: ${displayAccountingValue(point.inventoryValueNokOre)} på lager`}</title></circle>
          <circle className="accounting-chart__dot accounting-chart__dot--consumed" cx={x(index)} cy={y(point.consumedValueNokOre)} r="4"><title>{`${displayAccountingMonth(point.month, true)}: ${displayAccountingValue(point.consumedValueNokOre)} drukket`}</title></circle>
        </g>)}
        {labelIndexes.map((index) => <text className="accounting-chart__axis accounting-chart__axis--month" key={points[index].month} x={x(index)} y={height - 14} textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>{displayAccountingMonth(points[index].month, true)}</text>)}
      </svg>
    </div>
  );
}

function BottleInfoCard({ bottle, index, action, refresh }: { bottle: AvailableBottle; index: number; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const initialPrice = formatPurchasePriceInput(bottle.priceNokOre);
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(initialPrice);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `bottle-price-${bottle.bottleId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValidPurchasePrice(price)) {
      setError("Skriv en positiv pris med maks fem sifre og to desimaler, eller la feltet stå tomt.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await action<{ priceNokOre: number }>({ action: "updateBottlePrice", bottleId: bottle.bottleId, purchasePrice: price });
      setPrice(formatPurchasePriceInput(result.priceNokOre));
      await refresh(true);
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Prisen kunne ikke lagres.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setPrice(initialPrice);
    setError(null);
    setEditing(false);
  };

  return (
    <article className="bottle-info-card">
      <div className="bottle-info-card__heading">
        <span><b>Flaske {index + 1}</b><small>{displayPrice(bottle.priceNokOre)}</small></span>
        {!editing && <button className="text-button bottle-price-edit-button" type="button" onClick={() => setEditing(true)} aria-label={`Rediger pris for flaske ${index + 1}`}><Pencil aria-hidden="true" /> Rediger pris</button>}
      </div>
      <dl><div><dt>Kjøpt</dt><dd>{displayDate(bottle.purchaseDate)}</dd></div><div><dt>Lagt til</dt><dd>{displayDate(bottle.addedAt)} av {bottle.addedBy}</dd></div></dl>
      {editing && <form className="bottle-price-form" onSubmit={save}>
        <label htmlFor={inputId}>Pris per flaske (NOK)</label>
        <div className="bottle-price-form__controls">
          <span className="price-input"><input id={inputId} inputMode="decimal" value={price} onChange={(event) => { const next = event.target.value; if (isPartialPurchasePrice(next)) { setPrice(next); setError(null); } }} placeholder="0,00" aria-invalid={Boolean(error)} aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`} /><span>kr</span></span>
          <button className="text-button" type="button" onClick={cancel} disabled={busy}>Avbryt</button>
          <button className="primary-button" disabled={busy || price === initialPrice}>{busy ? <LoaderCircle className="spin" /> : <Check />} Lagre</button>
        </div>
        <small className="bottle-price-form__hint" id={hintId}>La feltet stå tomt for å fjerne registrert pris.</small>
        {error && <p className="purchase-fields__error" id={errorId} role="alert">{error}</p>}
      </form>}
    </article>
  );
}

function UnpricedBottleRow({ bottle, action, refresh }: { bottle: UnpricedBottle; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!price.trim()) return;
    setBusy(true); setError(null);
    try {
      await action({ action: "updateBottlePrice", bottleId: bottle.bottleId, purchasePrice: price });
      await refresh(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Prisen kunne ikke lagres.");
    } finally { setBusy(false); }
  };
  return (
    <article className="unpriced-bottle-row">
      <WineArtwork wine={bottle} size="small" />
      <div className="unpriced-bottle-copy"><span className="eyebrow">{bottle.status === "available" ? "På lager" : `Drukket ${displayDate(bottle.consumedAt)}`}</span><b>{bottle.name}</b><small>{bottle.vintage} · {bottle.producer || "Produsent ikke oppgitt"}</small><em>Kjøpt {displayDate(bottle.purchaseDate)}</em></div>
      <form onSubmit={save}>
        <label htmlFor={`unpriced-${bottle.bottleId}`}>Kjøpspris</label>
        <div className="unpriced-price-control"><span className="price-input"><input id={`unpriced-${bottle.bottleId}`} inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0,00" aria-describedby={error ? `unpriced-error-${bottle.bottleId}` : undefined} /><span>kr</span></span><button className="primary-button" disabled={busy || !price.trim()}>{busy ? <LoaderCircle className="spin" /> : <Check />} Lagre</button></div>
        {error && <p className="purchase-fields__error" id={`unpriced-error-${bottle.bottleId}`} role="alert">{error}</p>}
      </form>
    </article>
  );
}

function UnpricedBottlesDialog({ bottles, action, refresh, onClose }: { bottles: UnpricedBottle[]; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void>; onClose: () => void }) {
  return (
    <Modal title="Flasker uten pris" onClose={onClose} className="unpriced-bottles-modal">
      <div className="unpriced-bottles-content">
        {bottles.length ? <><header><span className="eyebrow">Oppdater vinregnskapet</span><h3>Legg inn det du betalte</h3><p>Både flasker på lager og drukne flasker vises her. Når en pris lagres, oppdateres verdiene og grafen automatisk.</p></header><div className="unpriced-bottle-list">{bottles.map((bottle) => <UnpricedBottleRow bottle={bottle} action={action} refresh={refresh} key={bottle.bottleId} />)}</div></> : <div className="unpriced-complete"><CircleCheck aria-hidden="true" /><h3>Alle flaskene har pris</h3><p>Vinregnskapet er oppdatert.</p><button className="primary-button" type="button" onClick={onClose}>Ferdig</button></div>}
      </div>
    </Modal>
  );
}

function WineAccounting({ data, action, refresh }: { data: AppData; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const [period, setPeriod] = useState<AccountingPeriod>("all");
  const [showUnpriced, setShowUnpriced] = useState(false);
  const allPoints = useMemo(() => buildAccountingTimeline(data.accounting.monthly), [data.accounting.monthly]);
  const points = useMemo(() => filterAccountingTimeline(allPoints, period), [allPoints, period]);
  const consumedValue = points.reduce((total, point) => total + point.consumedValueNokOre, 0);
  const periodCopy = accountingPeriodOptions.find((option) => option.value === period)?.shortLabel ?? "valgt periode";
  const unpricedCount = data.accounting.inventoryUnpricedCount + data.accounting.consumedUnpricedCount;

  return (
    <section className="profile-card accounting-card" aria-labelledby="accounting-title">
      <div className="accounting-heading">
        <div className="card-title"><span><WalletCards /></span><div><span className="eyebrow">Vinregnskap</span><h2 id="accounting-title">Verdien i vinskapet</h2></div></div>
        <label className="accounting-period">Periode<select value={period} onChange={(event) => setPeriod(event.target.value as AccountingPeriod)}>{accountingPeriodOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
      </div>
      <div className="accounting-values" aria-label="Verdier i kroner">
        <article><span className="accounting-value-icon accounting-value-icon--inventory"><WineIcon aria-hidden="true" /></span><div><small>Verdi på lager</small><strong>{displayAccountingValue(data.accounting.inventoryValueNokOre)}</strong><em>Nå · {data.stats.available} {data.stats.available === 1 ? "flaske" : "flasker"}</em></div></article>
        <article><span className="accounting-value-icon accounting-value-icon--consumed"><ChartLine aria-hidden="true" /></span><div><small>Verdi drukket</small><strong>{displayAccountingValue(consumedValue)}</strong><em>{periodCopy.charAt(0).toUpperCase() + periodCopy.slice(1)}</em></div></article>
      </div>
      <div className="accounting-chart-heading"><div><b>Beløp per måned</b><small>Lagerverdi ved månedsslutt og drukket verdi i måneden</small></div><div className="accounting-legend" aria-label="Forklaring"><span><i className="inventory" /> På lager</span><span><i className="consumed" /> Drukket</span></div></div>
      <AccountingChart points={points} />
      {unpricedCount > 0 && <div className="accounting-note"><Info aria-hidden="true" /><span><b>{unpricedCount} {unpricedCount === 1 ? "flaske mangler" : "flasker mangler"} pris</b><small>Disse er ikke med i beløpene ennå.</small></span><button className="secondary-button secondary-button--compact" type="button" onClick={() => setShowUnpriced(true)}>Finn flaskene</button></div>}
      {showUnpriced && <UnpricedBottlesDialog bottles={data.accounting.unpricedBottles} action={action} refresh={refresh} onClose={() => setShowUnpriced(false)} />}
    </section>
  );
}

function ProfileScreen({ data, action, refresh, theme, setTheme, canInstall, onInstall, onSwitch, onCreate, switching }: { data: AppData; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void>; theme: Theme; setTheme: (theme: Theme) => void; canInstall: boolean; onInstall: () => Promise<void>; onSwitch: (cellarId: string) => Promise<void>; onCreate: () => void; switching: boolean }) {
  const [email, setEmail] = useState("");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const createInvite = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      const result = await action<{ token: string }>({ action: "invite", email });
      setInviteLink(`${window.location.origin}/?invite=${result.token}`);
    } finally { setBusy(false); }
  };
  const copy = async () => { if (!inviteLink) return; await navigator.clipboard.writeText(inviteLink); setCopied(true); window.setTimeout(() => setCopied(false), 1800); };
  return (
    <div className="page profile-page">
      <header className="page-heading"><div><span className="eyebrow">Konto og innstillinger</span><h1>Profil</h1><p>Her kan du bytte vinskap, invitere andre og rydde i merkelappene.</p></div></header>
      <div className="profile-grid">
        {canInstall && <section className="profile-card install-card"><div className="card-title"><span><Download /></span><div><span className="eyebrow">På denne enheten</span><h2>Bruk Vinskapet som app</h2></div></div><p>Åpne Vinskapet direkte fra startskjermen og få en mer app-lignende opplevelse.</p><button className="primary-button" type="button" onClick={() => void onInstall()}><Download /> Installer app</button></section>}
        <section className="profile-card account-card"><span className="large-avatar">{data.user.displayName.slice(0, 1).toUpperCase()}</span><div><span className="eyebrow">Din konto</span><h2>{data.user.displayName}</h2><p>{data.user.email}</p>{data.user.isDemo && <span className="demo-badge">Prøvevinskap</span>}</div><a className="secondary-button" href="/signout-with-chatgpt?return_to=%2F">Logg ut</a></section>
        <WineAccounting data={data} action={action} refresh={refresh} />
        <section className="profile-card cellars-card">
          <div className="card-title"><span><WineIcon /></span><div><span className="eyebrow">Dine vinskap</span><h2>Velg eller opprett vinskap</h2></div></div>
          <p>Hvert vinskap har egen beholdning, historikk og medlemmer.</p>
          <div className="cellar-list" role="list" aria-label="Vinskap du har tilgang til">
            {data.cellars.map((cellar) => {
              const selected = cellar.id === data.cellar?.id;
              return (
                <button key={cellar.id} type="button" className={selected ? "selected" : ""} onClick={() => void onSwitch(cellar.id)} disabled={switching} aria-pressed={selected}>
                  <span className="cellar-list__icon"><WineIcon /></span>
                  <span><b>{cellar.name}</b><small>{cellar.role === "owner" ? "Du eier dette vinskapet" : "Delt med deg"}</small></span>
                  {selected ? <Check aria-label="Aktivt vinskap" /> : <ChevronRight aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <button className="secondary-button cellar-create-button" type="button" onClick={onCreate}><Plus /> Opprett nytt vinskap</button>
        </section>
        <section className="profile-card theme-card"><div className="card-title"><span>{theme === "dark" ? <Moon /> : <Sun />}</span><div><span className="eyebrow">Utseende</span><h2>Velg tema</h2></div></div><div className="theme-choice" role="group" aria-label="Velg lyst eller mørkt tema"><button type="button" className={theme === "light" ? "selected" : ""} aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun /><span><b>Lyst</b><small>Rolig og luftig</small></span>{theme === "light" && <Check />}</button><button type="button" className={theme === "dark" ? "selected" : ""} aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon /><span><b>Mørkt</b><small>Behagelig i dempet lys</small></span>{theme === "dark" && <Check />}</button></div></section>
        <section className="profile-card"><div className="card-title"><span><UsersRound /></span><div><span className="eyebrow">Aktivt vinskap</span><h2>{data.cellar?.name}</h2></div></div><div className="member-list">{data.members.map((member) => <div key={member.id}><span className="avatar">{member.displayName.slice(0, 1).toUpperCase()}</span><span><b>{member.displayName}</b><small>{member.email}</small></span>{member.id === data.user.id && <em>Deg</em>}</div>)}</div></section>
        <TagManager tags={data.tags} action={action} refresh={refresh} />
        <section className="profile-card invite-card"><div className="card-title"><span><Share2 /></span><div><span className="eyebrow">Inviter et medlem</span><h2>Del vinskapet</h2></div></div><p>Lenken er gyldig i syv dager og kan bare brukes av e-postadressen du oppgir.</p><form onSubmit={createInvite}><label>E-postadresse<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="navn@eksempel.no" required /></label><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Share2 />} Lag invitasjon</button></form>{inviteLink && <div className="invite-link" role="status"><CircleCheck /><span><b>Invitasjonen er klar</b><small>Send lenken til {email}.</small></span><button className="secondary-button" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Kopiert" : "Kopier"}</button></div>}</section>
        <section className="profile-card data-card"><div className="card-title"><span><RefreshCw /></span><div><span className="eyebrow">Lagring</span><h2>Alt er lagret</h2></div></div><p>Endringene dine lagres automatisk og vises for alle som har tilgang til vinskapet.</p><small>Sist lagret {data.syncedAt ? displayDate(data.syncedAt) : "nå"}</small></section>
      </div>
    </div>
  );
}

function TagManager({ tags, action, refresh }: { tags: Tag[]; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startEditing = (tag: Tag) => {
    setEditingId(tag.id);
    setName(tag.name);
    setError(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const current = tags.find((tag) => tag.id === editingId);
    const nextName = name.trim();
    if (!current || !nextName || nextName === current.name) { setEditingId(null); return; }
    const normalized = nextName.toLocaleLowerCase("nb-NO");
    const existing = tags.find((tag) => tag.id !== current.id && tag.name.toLocaleLowerCase("nb-NO") === normalized);
    if (existing && !window.confirm(`«${existing.name}» finnes allerede. Vil du samle alle vinene under denne merkelappen?`)) return;

    setBusyId(current.id);
    setError(null);
    try {
      if (existing) {
        await action({ action: "mergeTags", sourceTagId: current.id, targetTagId: existing.id });
      } else {
        await action({ action: "renameTag", tagId: current.id, name: nextName });
      }
      setEditingId(null);
      await refresh(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke endre merkelappen.");
    } finally { setBusyId(null); }
  };

  const remove = async (tag: Tag) => {
    const question = tag.wineCount > 0
      ? `«${tag.name}» brukes på ${tag.wineCount} ${tag.wineCount === 1 ? "vin" : "viner"}. Vil du fjerne merkelappen fra alle? Vinene blir ikke slettet.`
      : `Vil du slette merkelappen «${tag.name}»?`;
    if (!window.confirm(question)) return;
    setBusyId(tag.id);
    setError(null);
    try {
      await action({ action: "deleteTag", tagId: tag.id });
      if (editingId === tag.id) setEditingId(null);
      await refresh(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke slette merkelappen.");
    } finally { setBusyId(null); }
  };

  return (
    <section className="profile-card tag-manager-card">
      <div className="card-title"><span><Tags /></span><div><span className="eyebrow">Merkelapper</span><h2>Endre merkelapper</h2></div></div>
      <p>Nye merkelapper lager du når du åpner en vin. Her kan du endre navn eller slette dem.</p>
      {tags.length ? (
        <div className="tag-manager-list">
          {tags.map((tag) => editingId === tag.id ? (
            <form key={tag.id} className="tag-manager-edit" onSubmit={save}>
              <label htmlFor={`tag-name-${tag.id}`}>Nytt navn</label>
              <input id={`tag-name-${tag.id}`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
              <div className="tag-manager-edit__actions">
                <button className="secondary-button" type="button" onClick={() => setEditingId(null)}>Avbryt</button>
                <button className="primary-button" disabled={!name.trim() || busyId === tag.id}>{busyId === tag.id ? <LoaderCircle className="spin" /> : <Check />} Lagre</button>
              </div>
            </form>
          ) : (
            <div className="tag-manager-row" key={tag.id}>
              <span className={`tag-dot tag-dot--${tag.color}`} />
              <span><b>{tag.name}</b><small>{tag.wineCount} {tag.wineCount === 1 ? "vin" : "viner"}</small></span>
              <div className="tag-manager-row__actions">
                <button className="text-button" type="button" onClick={() => startEditing(tag)} disabled={busyId !== null}><Pencil /> Endre</button>
                <button className="icon-button danger" type="button" onClick={() => void remove(tag)} disabled={busyId !== null} aria-label={`Slett merkelappen ${tag.name}`}>{busyId === tag.id ? <LoaderCircle className="spin" /> : <Trash2 />}</button>
              </div>
            </div>
          ))}
        </div>
      ) : <p className="tag-manager-empty">Ingen merkelapper ennå. Åpne en vin for å lage den første.</p>}
      {error && <p className="form-error" role="alert"><AlertTriangle />{error}</p>}
    </section>
  );
}

function WineDetail({ wine, cellarId, tags, action, refresh, consumption, onClose, onDrink, onRate }: { wine: Wine; cellarId: string; tags: Tag[]; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void>; consumption?: Consumption | null; onClose: () => void; onDrink: (wine: Wine) => void; onRate: (item: Consumption) => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [purchase, setPurchase] = useState<PurchaseDetails>(defaultPurchaseDetails);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [showRemoveForm, setShowRemoveForm] = useState(false);
  const [removalReason, setRemovalReason] = useState<BottleRemovalReason>("other");
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [showTagCreator, setShowTagCreator] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [tagBusyId, setTagBusyId] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const addFormRef = useRef<HTMLFormElement | null>(null);
  const removeFormRef = useRef<HTMLFormElement | null>(null);
  const [form, setForm] = useState({ name: wine.name, producer: wine.producer ?? "", wineType: wine.wineType, country: wine.country ?? "", region: wine.region ?? "", grapes: wine.grapes.join(", "), drinkStart: wine.drinkStart ?? "", drinkEnd: wine.drinkEnd ?? "" });
  useEffect(() => {
    const panel = showAddForm ? addFormRef.current : showRemoveForm ? removeFormRef.current : null;
    if (!panel) return;
    const frame = window.requestAnimationFrame(() => {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      panel.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
      panel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showAddForm, showRemoveForm]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try { await action({ action: "updateWine", vintageId: wine.vintageId, ...form, grapes: form.grapes }); await refresh(true); setEditing(false); }
    finally { setBusy(false); }
  };
  const replaceImage = async (file: File | undefined) => {
    if (!file || !cellarId) return;
    setImageBusy(true);
    setImageError(null);
    let uploadedImageId = "";
    try {
      const prepared = await prepareLabelImage(file);
      const blockingIssue = prepared.issues.find((issue) => issue.severity === "error");
      if (blockingIssue) throw new Error(blockingIssue.message);
      const upload = new FormData();
      upload.set("cellarId", cellarId);
      upload.set("labelSessionId", crypto.randomUUID());
      upload.set("labelType", "front");
      upload.set("width", String(prepared.width));
      upload.set("height", String(prepared.height));
      upload.set("image", prepared.blob, "front.jpg");
      const uploaded = await parseResponse<{ id: string }>(await fetch("/api/label-images", { method: "POST", body: upload }));
      uploadedImageId = uploaded.id;
      await action({ action: "updateWineImage", vintageId: wine.vintageId, imageId: uploaded.id });
      await refresh(true);
    } catch (caught) {
      if (uploadedImageId) {
        await fetch(`/api/label-images/${encodeURIComponent(uploadedImageId)}`, { method: "DELETE" }).catch(() => undefined);
      }
      setImageError(caught instanceof Error ? caught.message : "Bildet kunne ikke lagres.");
    } finally {
      setImageBusy(false);
    }
  };
  const removeImage = async () => {
    setImageBusy(true);
    setImageError(null);
    try {
      await action({ action: "updateWineImage", vintageId: wine.vintageId, imageId: null });
      await refresh(true);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Bildet kunne ikke fjernes.");
    } finally {
      setImageBusy(false);
    }
  };
  const toggle = async (tagId: string) => {
    setTagBusyId(tagId);
    setTagError(null);
    try {
      await action({ action: "toggleTag", vintageId: wine.vintageId, tagId });
      await refresh(true);
    } catch (caught) {
      setTagError(caught instanceof Error ? caught.message : "Kunne ikke endre merkelappen.");
    } finally { setTagBusyId(null); }
  };
  const assignTag = async (event: FormEvent) => {
    event.preventDefault();
    if (!tagQuery.trim()) return;
    setTagBusy(true);
    setTagError(null);
    try {
      await action({ action: "assignTag", vintageId: wine.vintageId, name: tagQuery });
      setTagQuery("");
      setShowTagCreator(false);
      await refresh(true);
    } catch (caught) {
      setTagError(caught instanceof Error ? caught.message : "Kunne ikke legge til merkelappen.");
    } finally { setTagBusy(false); }
  };
  const openAddForm = () => {
    setPurchase(defaultPurchaseDetails());
    setPurchaseError(null);
    setShowRemoveForm(false);
    setRemoveError(null);
    setShowAddForm(true);
  };
  const openRemoveForm = () => {
    setShowAddForm(false);
    setPurchaseError(null);
    setRemovalReason("other");
    setRemoveError(null);
    setShowRemoveForm(true);
  };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = purchaseDetailsError(purchase);
    if (validationError) {
      setPurchaseError(validationError);
      return;
    }
    setBusy(true);
    try {
      await action({ action: "addWine", ...wine, count: 1, ...purchase });
      await refresh(true);
      setShowAddForm(false);
      setPurchase(defaultPurchaseDetails());
    } catch (caught) {
      setPurchaseError(caught instanceof Error ? caught.message : "Flasken kunne ikke legges til.");
    } finally { setBusy(false); }
  };
  const removeBottle = async (event: FormEvent) => {
    event.preventDefault();
    if (!wine.availableCount) {
      setRemoveError("Det er ingen flasker å fjerne.");
      return;
    }
    setBusy(true);
    setRemoveError(null);
    try {
      await action({ action: "removeBottle", vintageId: wine.vintageId, reason: removalReason });
      await refresh(true);
      setShowRemoveForm(false);
    } catch (caught) {
      setRemoveError(caught instanceof Error ? caught.message : "Flasken kunne ikke fjernes.");
    } finally { setBusy(false); }
  };
  const removedCount = Math.max(0, wine.totalCount - wine.availableCount - wine.consumedCount);
  const publicBarcode = /^\d{8}$|^\d{12,14}$/.test(wine.barcode) ? wine.barcode : null;
  const publicSourceUrl = wine.sourceUrl && /^https?:\/\//i.test(wine.sourceUrl) ? wine.sourceUrl : null;
  const hasTasteProfile = wine.foodPairings.length > 0 || wine.servingStyle !== "unknown" || wine.aromas.length > 0 || wine.flavors.length > 0 || Boolean(wine.tastingNote);
  const storageTemperature = temperatureRange(wine.storageTemperatureMinC, wine.storageTemperatureMaxC);
  const servingTemperature = temperatureRange(wine.servingTemperatureMinC, wine.servingTemperatureMaxC);
  const hasCareProfile = Boolean(wine.storageAdvice || storageTemperature || servingTemperature);
  const hasWineProfile = hasTasteProfile || hasCareProfile;
  const profileIsAiGenerated = wine.profileSource === "openai";
  const servingStyle = SERVING_STYLE_COPY[wine.servingStyle];
  return (
    <Modal title={`${wine.name} ${wine.vintage}`} onClose={onClose} className="wine-detail-modal">
      <div className="detail-hero"><WineArtwork wine={wine} size="large" /><div><StatusPill wine={wine} /><span className="eyebrow">{wineTypeCopy[wine.wineType]} · {wine.vintage}</span><h3>{wine.name}</h3><p>{wine.producer || "Produsent ikke oppgitt"}</p><div className="detail-count"><b>{wine.availableCount}</b><span>flasker på lager</span></div></div></div>
      <section className="detail-image-manager" aria-label="Oversiktsbilde">
        <div><b>Frontetikett i oversikten</b></div>
        <div className="detail-image-manager__actions">
          <label className={`secondary-button detail-image-upload ${imageBusy ? "disabled" : ""}`}>
            {imageBusy ? <LoaderCircle className="spin" /> : <Camera />} {wine.imageUrl ? "Bytt bilde" : "Legg til bilde"}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={imageBusy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void replaceImage(file); }} />
          </label>
          {wine.imageUrl && <button className="text-button" type="button" disabled={imageBusy} onClick={() => void removeImage()}><ImageOff /> Fjern bilde</button>}
        </div>
        {imageError && <p className="form-error" role="alert"><AlertTriangle />{imageError}</p>}
      </section>
      {editing ? <form className="edit-form" onSubmit={save}><div className="form-grid"><label>Navn<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label><label>Produsent<input value={form.producer} onChange={(event) => setForm({ ...form, producer: event.target.value })} /></label><label>Vintype<select value={form.wineType} onChange={(event) => setForm({ ...form, wineType: event.target.value })}>{Object.entries(wineTypeCopy).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Land<input value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} /></label><label>Region<input value={form.region} onChange={(event) => setForm({ ...form, region: event.target.value })} /></label><label>Druer<input value={form.grapes} onChange={(event) => setForm({ ...form, grapes: event.target.value })} /></label><label>Drikk fra<input type="month" value={form.drinkStart} onChange={(event) => setForm({ ...form, drinkStart: event.target.value })} /></label><label>Drikk til<input type="month" value={form.drinkEnd} onChange={(event) => setForm({ ...form, drinkEnd: event.target.value })} /></label></div><div className="button-row"><button type="button" className="secondary-button" onClick={() => setEditing(false)}>Avbryt</button><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Check />} Lagre endringer</button></div></form> : <>
        <div className="detail-facts"><div><CalendarRange /><span><small>Anbefalt periode</small><b>{drinkWindow(wine)}</b></span></div><div><MapPin /><span><small>Opprinnelse</small><b>{[wine.region, wine.country].filter(Boolean).join(", ") || "Ikke oppgitt"}</b></span></div><div><Grape /><span><small>Druer</small><b>{wine.grapes.join(", ") || "Ikke oppgitt"}</b></span></div></div>
        {consumption && <ConsumptionReview item={consumption} onRate={() => onRate(consumption)} />}
        {hasWineProfile && <section className="detail-section wine-profile-section" aria-labelledby="wine-profile-heading">
          <div className="section-heading"><div><span className="eyebrow">Smaksprofil og servering</span><h3 id="wine-profile-heading">Hva vinen passer til</h3></div>{profileIsAiGenerated && <span className="profile-ai-badge" title="Opplysningene i denne seksjonen er generert med AI"><Sparkles aria-hidden="true" /> AI-generert</span>}</div>
          {hasCareProfile && <div className="wine-care-grid">
            {(wine.storageAdvice || storageTemperature) && <div><span><Moon aria-hidden="true" /><b>Oppbevaring</b></span><p>{[wine.storageAdvice, storageTemperature].filter(Boolean).join(" · ")}</p></div>}
            {servingTemperature && <div><span><Thermometer aria-hidden="true" /><b>Drikketemperatur</b></span><p>{servingTemperature}</p></div>}
          </div>}
          {hasTasteProfile && <div className={`serving-style serving-style--${wine.servingStyle}`}><Utensils aria-hidden="true" /><span><b>{servingStyle.label}</b><small>{wine.servingAdvice || servingStyle.description}</small></span></div>}
          {wine.foodPairings.length > 0 && <div className="profile-block"><b>Passer godt til</b><div className="profile-tags">{wine.foodPairings.map((pairing) => <span key={pairing}>{foodPairingLabel(pairing)}</span>)}</div></div>}
          {(wine.aromas.length > 0 || wine.flavors.length > 0) && <div className="sensory-grid">
            {wine.aromas.length > 0 && <div><span><Sparkles aria-hidden="true" /><b>Lukt</b></span><p>{wine.aromas.join(" · ")}</p></div>}
            {wine.flavors.length > 0 && <div><span><WineIcon aria-hidden="true" /><b>Smak</b></span><p>{wine.flavors.join(" · ")}</p></div>}
          </div>}
          {wine.tastingNote && <div className="tasting-note"><b>Analyse av vinen</b><p>{wine.tastingNote}</p></div>}
        </section>}
        <div className="detail-more">
          <button className="detail-more-toggle" type="button" aria-expanded={showMoreInfo} aria-controls="wine-more-info" onClick={() => setShowMoreInfo((current) => !current)}><span><Info aria-hidden="true" /><span><b>Mer info</b><small>Kjøp, pris og registrerte opplysninger</small></span></span><ChevronDown className={showMoreInfo ? "open" : ""} aria-hidden="true" /></button>
          {showMoreInfo && <section className="detail-more-panel" id="wine-more-info" aria-label="Mer informasjon om vinen">
            <div className="detail-more-heading"><span className="eyebrow">Flaskene på lager</span><h3>Kjøp og pris</h3></div>
            {wine.availableBottles?.length ? <div className="bottle-info-list">{wine.availableBottles.map((bottle, index) => <BottleInfoCard bottle={bottle} index={index} action={action} refresh={refresh} key={bottle.bottleId} />)}</div> : <p className="detail-more-empty">Ingen kjøpsopplysninger er registrert for flaskene på lager.</p>}
            <div className="detail-more-heading detail-more-heading--record"><span className="eyebrow">Om vinen</span><h3>Registrerte opplysninger</h3></div>
            <dl className="wine-record-list">
              {publicBarcode && <div><dt>Strekkode</dt><dd>{publicBarcode}</dd></div>}
              <div><dt>Registrert totalt</dt><dd>{wine.totalCount} {wine.totalCount === 1 ? "flaske" : "flasker"}</dd></div>
              <div><dt>Drukket</dt><dd>{wine.consumedCount} {wine.consumedCount === 1 ? "flaske" : "flasker"}</dd></div>
              {removedCount > 0 && <div><dt>Fjernet</dt><dd>{removedCount} {removedCount === 1 ? "flaske" : "flasker"}</dd></div>}
            </dl>
            {wine.drinkExplanation && <div className="drink-explanation"><b>Om den anbefalte perioden</b><p>{wine.drinkExplanation}</p></div>}
            {publicSourceUrl && <a className="detail-source-link" href={publicSourceUrl} target="_blank" rel="noreferrer">Se kilden til vinopplysningene <ExternalLink aria-hidden="true" /></a>}
          </section>}
        </div>
        <section className="detail-section tag-section">
          <div className="section-heading tag-section-heading"><div><span className="eyebrow">Organiser vinen</span><h3>Merkelapper</h3></div><button className={`icon-button tag-add-button ${showTagCreator ? "open" : ""}`} type="button" aria-label={showTagCreator ? "Lukk ny merkelapp" : "Legg til ny merkelapp"} aria-expanded={showTagCreator} onClick={() => { setShowTagCreator((current) => !current); setTagError(null); }}><Plus /></button></div>
          <p className="tag-section-intro">Trykk på merkelappene du vil bruke.</p>
          {showTagCreator && <form className="tag-create-form" onSubmit={assignTag}>
            <label htmlFor="new-tag-name">Ny merkelapp</label>
            <div><input id="new-tag-name" value={tagQuery} onChange={(event) => setTagQuery(event.target.value)} placeholder="F.eks. Må kjøpes igjen" maxLength={60} /><button className="primary-button" disabled={!tagQuery.trim() || tagBusy}>{tagBusy ? <LoaderCircle className="spin" /> : <Plus />} Legg til</button></div>
          </form>}
          <div className="tag-picker">
            {tags.map((tag) => <button type="button" key={tag.id} className={wine.tagIds.includes(tag.id) ? "selected" : ""} aria-pressed={wine.tagIds.includes(tag.id)} disabled={tagBusyId !== null || tagBusy} onClick={() => void toggle(tag.id)}>{tagBusyId === tag.id ? <LoaderCircle className="spin" /> : wine.tagIds.includes(tag.id) && <Check />}{tag.name}</button>)}
          </div>
          {!tags.length && <p className="tag-search-hint">Ingen merkelapper ennå. Trykk på pluss for å lage den første.</p>}
          {tagError && <p className="form-error" role="alert"><AlertTriangle />{tagError}</p>}
        </section>
        {showAddForm && <form className="detail-add-form" id="detail-add-panel" ref={addFormRef} role="region" aria-labelledby="detail-add-heading" onSubmit={add}>
          <div className="detail-add-form__heading"><span className="eyebrow">Ny flaske</span><h3 id="detail-add-heading" tabIndex={-1}>Legg til i vinskapet</h3><p>Datoen er satt til i dag. Pris er valgfritt.</p></div>
          <PurchaseFields
            {...purchase}
            compact
            error={purchaseError}
            onPurchaseDateChange={(purchaseDate) => { setPurchase((current) => ({ ...current, purchaseDate })); setPurchaseError(null); }}
            onPurchasePriceChange={(purchasePrice) => { setPurchase((current) => ({ ...current, purchasePrice })); setPurchaseError(null); }}
          />
          <div className="button-row"><button className="text-button" type="button" onClick={() => setShowAddForm(false)} disabled={busy}>Avbryt</button><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Plus />} Legg til flaske</button></div>
        </form>}
        {showRemoveForm && <form className="detail-remove-form" id="detail-remove-panel" ref={removeFormRef} role="region" aria-labelledby="detail-remove-heading" onSubmit={removeBottle}>
          <div className="detail-remove-form__heading"><span className="eyebrow">Fjern flaske</span><h3 id="detail-remove-heading" tabIndex={-1}>Fjern én fra beholdningen?</h3><p>Beholdningen reduseres med én. Flasken blir ikke registrert som drukket.</p></div>
          <fieldset className="remove-reason-picker">
            <legend>Hvorfor fjernes flasken?</legend>
            {([
              ["given_away", "Gitt bort"],
              ["broken", "Knust eller skadet"],
              ["other", "Annet"],
            ] as const).map(([value, label]) => <label key={value} className={removalReason === value ? "selected" : ""}><input type="radio" name="removal-reason" value={value} checked={removalReason === value} onChange={() => { setRemovalReason(value); setRemoveError(null); }} /><span>{label}</span></label>)}
          </fieldset>
          {removeError && <p className="form-error" role="alert"><AlertTriangle />{removeError}</p>}
          <div className="button-row"><button className="text-button" type="button" onClick={() => setShowRemoveForm(false)} disabled={busy}>Avbryt</button><button className="danger-button" disabled={busy || !wine.availableCount}>{busy ? <LoaderCircle className="spin" /> : <Trash2 />} Fjern flaske</button></div>
        </form>}
        <div className="detail-actions"><button className="secondary-button" type="button" onClick={() => { setShowAddForm(false); setShowRemoveForm(false); setEditing(true); }}><Pencil /> Rediger</button><button className="secondary-button" type="button" aria-expanded={showAddForm} aria-controls="detail-add-panel" onClick={() => showAddForm ? setShowAddForm(false) : openAddForm()} disabled={busy}>{showAddForm ? <X /> : <Plus />} {showAddForm ? "Lukk" : "Legg til"}</button><button className="secondary-button detail-remove-button" type="button" aria-expanded={showRemoveForm} aria-controls="detail-remove-panel" onClick={() => showRemoveForm ? setShowRemoveForm(false) : openRemoveForm()} disabled={busy || !wine.availableCount}>{showRemoveForm ? <X /> : <Trash2 />} {showRemoveForm ? "Lukk" : "Fjern"}</button><button className="primary-button" type="button" onClick={() => void onDrink(wine)} disabled={!wine.availableCount}><WineIcon /> Drikk én</button></div>
      </>}
    </Modal>
  );
}

function ConsumptionReview({ item, onRate }: { item: Consumption; onRate: () => void }) {
  const headingId = `consumption-review-${item.id}`;
  return (
    <section className="detail-section consumption-review" aria-labelledby={headingId}>
      <div className="consumption-review__heading">
        <div><span className="eyebrow">Drukket {displayDate(item.consumedAt)}</span><h3 id={headingId}>Vurdering</h3><small>Registrert av {item.consumedBy}</small></div>
        <button className="secondary-button secondary-button--compact" type="button" onClick={onRate}><Pencil aria-hidden="true" /> {item.rating ? "Rediger" : "Legg til"}</button>
      </div>
      <div className="consumption-review__score">
        <span className="consumption-review__stars" aria-label={item.rating ? `${item.rating} av 5 stjerner` : "Ikke vurdert"}>
          {Array.from({ length: 5 }, (_, index) => <Star key={index} className={item.rating && index < item.rating ? "filled" : ""} aria-hidden="true" />)}
        </span>
        <b>{item.rating ? `${item.rating} av 5 · ${ratingCopy[item.rating]}` : "Ikke vurdert ennå"}</b>
      </div>
      {item.note && <div className="consumption-review__note"><b>Notat</b><p>{item.note}</p></div>}
      {(item.foodTags.length > 0 || item.occasionTags.length > 0) && <div className="consumption-review__meta">
        {item.foodTags.length > 0 && <div><Utensils aria-hidden="true" /><span><small>Mat</small><b>{item.foodTags.join(", ")}</b></span></div>}
        {item.occasionTags.length > 0 && <div><PartyPopper aria-hidden="true" /><span><small>Anledning</small><b>{item.occasionTags.join(", ")}</b></span></div>}
      </div>}
    </section>
  );
}

function RatingDialog({ item, action, refresh, onClose }: { item: Consumption; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void>; onClose: () => void }) {
  const [rating, setRating] = useState<number | null>(item.rating);
  const [note, setNote] = useState(item.note ?? "");
  const [food, setFood] = useState(item.foodTags.join(", "));
  const [occasion, setOccasion] = useState(item.occasionTags.join(", "));
  const [date, setDate] = useState(() => new Date(item.consumedAt.endsWith("Z") ? item.consumedAt : `${item.consumedAt.replace(" ", "T")}Z`).toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try { await action({ action: "rateConsumption", consumptionId: item.id, rating, note, foodTags: food, occasionTags: occasion, consumedAt: `${date}T12:00:00.000Z` }); await refresh(true); onClose(); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={item.rating ? "Rediger vurdering" : "Hvordan var vinen?"} onClose={onClose} className="rating-modal">
      <form onSubmit={save}>
        <div className="rating-wine"><WineArtwork wine={item} /><span><small>{item.vintage}</small><b>{item.name}</b><em>Flasken er registrert som drukket</em></span></div>
        <fieldset className="star-field"><legend>Vurdering</legend><div>{[1, 2, 3, 4, 5].map((value) => <button type="button" key={value} onClick={() => setRating(value)} aria-label={`${value} stjerner`} aria-pressed={rating === value}><Star className={rating && value <= rating ? "filled" : ""} /></button>)}</div><small>{rating ? ratingCopy[rating] : "Valgfritt"}</small></fieldset>
        <label>Dato<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>Notat<textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Hva la du merke til?" rows={3} /></label>
        <div className="form-grid"><label><span><Utensils /> Mat</span><input value={food} onChange={(event) => setFood(event.target.value)} placeholder="Torsk, pasta" /></label><label><span><PartyPopper /> Anledning</span><input value={occasion} onChange={(event) => setOccasion(event.target.value)} placeholder="Middag, kos" /></label></div>
        <div className="button-row"><button type="button" className="text-button" onClick={onClose}>Gjør det senere</button><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Check />} Lagre vurdering</button></div>
      </form>
    </Modal>
  );
}
