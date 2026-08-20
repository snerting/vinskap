"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  Camera,
  ChartLine,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  ClipboardPaste,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Grape,
  GitMerge,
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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { readClipboardImageFile } from "@/lib/clipboard-image";
import {
  accessRoleLabel,
  canEditCellar,
  canManageCellarAccess,
  type CellarRole,
  type ShareAccessRole,
} from "@/lib/cellar-access";
import { blocksWineOverviewImage, prepareLabelImage } from "@/lib/image-quality";
import { formatPurchasePriceInput, isPartialPurchasePrice, isValidPurchaseDate, isValidPurchasePrice } from "@/lib/purchase";
import { compareDrinkPriority, getDrinkStatus, type DrinkStatus } from "@/lib/wine-logic";
import {
  buildAccountingTimeline,
  filterAccountingActivities,
  filterAccountingTimeline,
  layoutAccountingActivityMarkers,
  type AccountingActivity,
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
import {
  countTags,
  filterAndSortTags,
  normalizeTagQuery,
  orderTagsForPicker,
  tagNamesMatch,
  type TagFilter,
  type TagSort,
} from "@/lib/tag-management";

type Tab = "home" | "wines" | "scan" | "profile";
type ProfileView = "overview" | "tags";
type InventoryTab = "available" | "consumed";
type Theme = "light" | "dark";
type WineSort = "priority" | "drinkEnd" | "name" | "producer" | "country" | "region" | "grape" | "type" | "vintageDesc" | "vintageAsc" | "countDesc" | "recent";
type BottleRemovalReason = "given_away" | "broken" | "other";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type AppUser = { id: string; email: string; displayName: string; isDemo: boolean };
type Cellar = { id: string; name: string; createdBy: string; ownerDisplayName: string; membershipRole: CellarRole; role: CellarRole; joinedAt: string };
type Member = { id: string; email: string; displayName: string; role: CellarRole; joinedAt: string };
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

type WineSource = {
  sourceId: string;
  url: string;
  title: string;
  publisher: string | null;
  retrievedAt: string | null;
  sourceType: string;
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
  sources: WineSource[];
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
  productAiManualFields: string[];
  vintageAiManualFields: string[];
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
    activities: AccountingActivity[];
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

function displaySyncTime(value: string | null | undefined): string {
  if (!value) return "nettopp";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return displayDate(value);
  const now = new Date();
  const time = new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit" }).format(date);
  if (date.toDateString() === now.toDateString()) return `i dag kl. ${time}`;
  return `${displayDate(value)} kl. ${time}`;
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

function Modal({ title, onClose, children, className = "", closeDisabled = false, backAction = false }: { title: string; onClose: () => void; children: ReactNode; className?: string; closeDisabled?: boolean; backAction?: boolean }) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => { closeDisabledRef.current = closeDisabled; }, [closeDisabled]);
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      if (!closeButtonRef.current?.disabled) closeButtonRef.current?.focus();
      else modalRef.current?.focus();
    });
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && !closeDisabledRef.current) {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !modalRef.current) return;
      const focusable = [...modalRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (!focusable.length) {
        event.preventDefault();
        modalRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !modalRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !modalRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKey);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !closeDisabled && onClose()}>
      <section ref={modalRef} className={`modal-card ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button ref={closeButtonRef} className="icon-button" type="button" onClick={onClose} aria-label={backAction ? "Tilbake til vindetaljer" : "Lukk"} disabled={closeDisabled}>
            {backAction ? <ArrowLeft aria-hidden="true" /> : <X aria-hidden="true" />}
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

function DrinkBottleDialog({ wine, tags, busy, error, onClose, onConfirm }: {
  wine: Wine;
  tags: Tag[];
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
          tags={tags}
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

function WineCard({ wine, canEdit, onOpen, onDrink }: { wine: Wine; canEdit: boolean; onOpen: () => void; onDrink: () => void }) {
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
        {canEdit && <button type="button" className="secondary-button secondary-button--compact" onClick={onDrink} disabled={wine.availableCount < 1}>
          <WineIcon aria-hidden="true" /> Drikk én
        </button>}
      </div>
    </article>
  );
}

export default function VinskapetApp() {
  const [data, setData] = useState<AppData | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [profileView, setProfileView] = useState<ProfileView>("overview");
  const [inventoryTab, setInventoryTab] = useState<InventoryTab>("available");
  const [requestedInventoryTagId, setRequestedInventoryTagId] = useState<string | null>(null);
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

  const load = useCallback(async (quiet = false, requestedCellarId?: string | null, reportFailure = false): Promise<void> => {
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
      if (reportFailure) throw caught;
    } finally {
      if (sequence === loadSequenceRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, []);

  const manualRefresh = useCallback(async () => {
    if (offline) {
      setToast({ message: "Koble til nett før du oppdaterer vinskapet." });
      return;
    }
    try {
      await load(true, undefined, true);
      setToast({ message: "Vinskapet er oppdatert." });
    } catch {
      setToast({ message: "Kunne ikke oppdatere vinskapet." });
    }
  }, [load, offline]);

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
    setProfileView("overview");
    setRequestedInventoryTagId(null);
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
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }
    return () => {
      window.removeEventListener("online", updateNetwork);
      window.removeEventListener("offline", updateNetwork);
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
    if (!canEditCellar(data?.cellar?.role)) return;
    setDrinkError(null);
    setDrinkTargetVintageId(wine.vintageId);
  }, [data?.cellar?.role]);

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

  const cellarEditable = canEditCellar(data.cellar.role);
  const cellarOwner = canManageCellarAccess(data.cellar.role);

  const drinkTarget = drinkTargetVintageId
    ? data.wines.find((wine) => wine.vintageId === drinkTargetVintageId) ?? null
    : null;
  const closeDrink = () => {
    if (drinkBusy) return;
    setDrinkTargetVintageId(null);
    setDrinkError(null);
  };
  const openScanner = () => { if (cellarEditable) setScannerOpen(true); };
  const openWine = (wine: Wine) => {
    setDetailConsumption(null);
    setDetailWine(wine);
  };
  const openConsumption = (item: Consumption) => {
    const wine = data.wines.find((candidate) => candidate.vintageId === item.vintageId);
    if (!wine) {
      if (cellarEditable) setRatingItem(item);
      return;
    }
    setRatingItem(null);
    setDetailConsumption(item);
    setDetailWine(wine);
  };
  const openRating = (item: Consumption) => {
    if (cellarEditable) setRatingItem(item);
  };
  const navItems: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    { id: "home", label: "Hjem", icon: <Home aria-hidden="true" /> },
    { id: "wines", label: "Viner", icon: <WineIcon aria-hidden="true" /> },
    ...(cellarEditable ? [{ id: "scan" as const, label: "Skann", icon: <ScanLine aria-hidden="true" /> }] : []),
    { id: "profile", label: "Profil", icon: <UserRound aria-hidden="true" /> },
  ];

  const selectTab = (next: Tab) => {
    if (next === "scan") {
      openScanner();
      return;
    }
    setProfileView("overview");
    if (next === "wines") setRequestedInventoryTagId(null);
    setTab(next);
  };

  const openTaggedWines = (tagId: string) => {
    setInventoryTab("available");
    setRequestedInventoryTagId(tagId);
    setProfileView("overview");
    setTab("wines");
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Hopp til innhold</a>
      <aside className="desktop-sidebar" aria-label="Hovednavigasjon">
        <div className="brand-lockup"><span className="brand-mark"><WineIcon aria-hidden="true" /></span><b>Vinskapet</b></div>
        <CellarSelector data={data} onSelect={(cellarId) => void switchCellar(cellarId)} disabled={syncing} />
        {cellarEditable && <button className="sidebar-scan-action" type="button" onClick={openScanner}>
          <span className="sidebar-scan-action__icon"><ScanLine aria-hidden="true" /></span>
          <span className="sidebar-scan-action__copy"><b>Skann flaske</b><small>Legg til, drikk eller fjern</small></span>
          <ChevronRight aria-hidden="true" />
        </button>}
        <nav aria-label="Hovedmeny">
          {navItems.filter((item) => item.id !== "scan").map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => selectTab(item.id)}>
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
            <button className="icon-button" type="button" onClick={() => void manualRefresh()} aria-label="Oppdater vinskapet" disabled={syncing}>
              <RefreshCw className={syncing ? "spin" : ""} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main id="main-content" className="main-content">
          {!cellarEditable && <div className="read-only-banner" role="status"><Info aria-hidden="true" /><span><b>Kun visning</b><small>Du kan se innholdet, men ikke legge til, endre, drikke eller fjerne vin.</small></span></div>}
          {tab === "home" && <HomeScreen data={data} canEdit={cellarEditable} syncing={syncing} onRefresh={manualRefresh} onScan={openScanner} onOpen={openWine} onDrink={requestDrink} />}
          {tab === "wines" && (
            <InventoryScreen
              data={data}
              canEdit={cellarEditable}
              inventoryTab={inventoryTab}
              setInventoryTab={setInventoryTab}
              requestedTagId={requestedInventoryTagId}
              onOpen={openWine}
              onOpenConsumed={openConsumption}
              onDrink={requestDrink}
              onScan={openScanner}
            />
          )}
          {tab === "profile" && (
            <ProfileScreen
              data={data}
              canEdit={cellarEditable}
              isOwner={cellarOwner}
              action={action}
              refresh={load}
              view={profileView}
              onOpenTags={() => setProfileView("tags")}
              onBackFromTags={() => setProfileView("overview")}
              onShowTaggedWines={openTaggedWines}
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

        <nav className="mobile-nav" aria-label="Hovednavigasjon" style={{ gridTemplateColumns: `repeat(${navItems.length}, 1fr)` }}>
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
          canEdit={cellarEditable}
          onClose={() => { setDetailWine(null); setDetailConsumption(null); }}
          onDrink={requestDrink}
          onRate={openRating}
        />
      )}
      {cellarEditable && drinkTarget && !ratingItem && (
        <DrinkBottleDialog
          wine={drinkTarget}
          tags={data.tags}
          busy={drinkBusy}
          error={drinkError}
          onClose={closeDrink}
          onConfirm={(bottleId) => void confirmDrink(drinkTarget, bottleId)}
        />
      )}
      {cellarEditable && ratingItem && <RatingDialog item={ratingItem} action={action} refresh={load} onClose={() => setRatingItem(null)} />}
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
      {cellarEditable && scannerOpen && (
        <WineScanDialog
          cellarId={data.cellar.id}
          wines={data.wines}
          tags={data.tags}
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
            <option key={cellar.id} value={cellar.id}>
              {cellar.name} · {cellar.createdBy === data.user.id ? "Eies av deg" : `Eier: ${cellar.ownerDisplayName}`}
            </option>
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

function HomeScreen({ data, canEdit, syncing, onRefresh, onScan, onOpen, onDrink }: {
  data: AppData;
  canEdit: boolean;
  syncing: boolean;
  onRefresh: () => Promise<void>;
  onScan: () => void;
  onOpen: (wine: Wine) => void;
  onDrink: (wine: Wine) => void;
}) {
  const homeRef = useRef<HTMLDivElement | null>(null);
  const pullStartRef = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const available = data.wines.filter((wine) => wine.availableCount > 0).sort(compareDrinkPriority);
  const overdue = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "overdue");
  const soon = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "soon");
  const ready = available.filter((wine) => getDrinkStatus(wine.drinkStart, wine.drinkEnd) === "ready");
  const overdueBottles = overdue.reduce((total, wine) => total + wine.availableCount, 0);
  const soonBottles = soon.reduce((total, wine) => total + wine.availableCount, 0);
  const readyBottles = ready.reduce((total, wine) => total + wine.availableCount, 0);
  const focus = [...overdue, ...soon, ...ready].slice(0, 4);
  const recent = [...available].sort((a, b) => b.latestAdded.localeCompare(a.latestAdded)).slice(0, 4);

  useEffect(() => {
    const element = homeRef.current;
    if (!element) return;
    const resetPull = () => {
      pullStartRef.current = null;
      pullDistanceRef.current = 0;
      setPullDistance(0);
    };
    const startPull = (event: TouchEvent) => {
      if (syncing || pullRefreshing || window.scrollY > 0 || event.touches.length !== 1) return;
      pullStartRef.current = event.touches[0].clientY;
    };
    const movePull = (event: TouchEvent) => {
      if (pullStartRef.current === null || event.touches.length !== 1) return;
      const distance = Math.max(0, event.touches[0].clientY - pullStartRef.current);
      if (!distance) return;
      event.preventDefault();
      const resistedDistance = Math.min(92, distance * 0.46);
      pullDistanceRef.current = resistedDistance;
      setPullDistance(resistedDistance);
    };
    const finishPull = () => {
      const shouldRefresh = pullDistanceRef.current >= 64 && !syncing && !pullRefreshing;
      pullStartRef.current = null;
      if (!shouldRefresh) {
        resetPull();
        return;
      }
      pullDistanceRef.current = 48;
      setPullDistance(48);
      setPullRefreshing(true);
      void onRefresh().finally(() => {
        setPullRefreshing(false);
        resetPull();
      });
    };

    element.addEventListener("touchstart", startPull, { passive: true });
    element.addEventListener("touchmove", movePull, { passive: false });
    element.addEventListener("touchend", finishPull);
    element.addEventListener("touchcancel", resetPull);
    return () => {
      element.removeEventListener("touchstart", startPull);
      element.removeEventListener("touchmove", movePull);
      element.removeEventListener("touchend", finishPull);
      element.removeEventListener("touchcancel", resetPull);
    };
  }, [onRefresh, pullRefreshing, syncing]);

  return (
    <div ref={homeRef} className="page home-page">
      <div className="home-pull-indicator" style={{ height: pullDistance }} aria-hidden="true">
        <RefreshCw className={pullRefreshing ? "spin" : ""} />
        <span>{pullRefreshing ? "Oppdaterer vinskapet" : pullDistance >= 64 ? "Slipp for å oppdatere" : "Dra ned for å oppdatere"}</span>
      </div>

      <section className="home-sync" aria-label="Synkronisering">
        <span className="home-sync__status">
          <RefreshCw className={syncing ? "spin" : ""} aria-hidden="true" />
          <span><b>{syncing ? "Oppdaterer vinskapet" : "Vinskapet er synkronisert"}</b><small>Sist oppdatert {displaySyncTime(data.syncedAt)}</small></span>
        </span>
        <button className="secondary-button secondary-button--compact" type="button" onClick={() => void onRefresh()} disabled={syncing}>
          <RefreshCw className={syncing ? "spin" : ""} aria-hidden="true" /> {syncing ? "Oppdaterer" : "Oppdater"}
        </button>
      </section>

      <section className="home-hero">
        <div>
          <span className="eyebrow">{data.cellar?.name}</span>
          <h1>{greeting()}, {firstName(data.user.displayName)}</h1>
          <p>{focus.length ? `${focus.length} ${focus.length === 1 ? "vin fortjener" : "viner fortjener"} oppmerksomheten din nå.` : "Vinskapet er i fin balanse akkurat nå."}</p>
        </div>
        {canEdit && <button className="hero-scan-button" type="button" onClick={onScan}>
          <span><ScanLine aria-hidden="true" /></span><b>Skann flaske</b><small>Legg til, drikk eller fjern</small>
        </button>}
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
                  <div className="button-row"><button className="secondary-button" onClick={() => onOpen(wine)}>Se detaljer</button>{canEdit && <button className="primary-button" onClick={() => onDrink(wine)}>Drikk én</button>}</div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={<WineIcon />} title="Ingen flasker krever oppmerksomhet" text={canEdit ? "Skann en flaske for å få en personlig prioritert oversikt." : "Det er ingen flasker som krever oppmerksomhet akkurat nå."} action={canEdit ? <button className="primary-button" onClick={onScan}><ScanLine /> Skann første flaske</button> : undefined} />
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

function InventoryScreen({ data, canEdit, inventoryTab, setInventoryTab, requestedTagId, onOpen, onOpenConsumed, onDrink, onScan }: {
  data: AppData; inventoryTab: InventoryTab; setInventoryTab: (tab: InventoryTab) => void; onOpen: (wine: Wine) => void;
  canEdit: boolean; requestedTagId?: string | null; onOpenConsumed: (item: Consumption) => void; onDrink: (wine: Wine) => void; onScan: () => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [country, setCountry] = useState("all");
  const [region, setRegion] = useState("all");
  const [grape, setGrape] = useState("all");
  const [tag, setTag] = useState(() => requestedTagId && data.tags.some((item) => item.id === requestedTagId) ? requestedTagId : "all");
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
      <header className="page-heading"><div><span className="eyebrow">{data.cellar?.name}</span><h1>Viner</h1><p>Finn det du har – og det du likte.</p></div>{canEdit && <button className="primary-button desktop-only" onClick={onScan}><ScanLine /> Skann flaske</button>}</header>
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
          {filtered.length ? <div className="wine-list">{filtered.map((wine) => <WineCard key={wine.vintageId} wine={wine} canEdit={canEdit} onOpen={() => onOpen(wine)} onDrink={() => onDrink(wine)} />)}</div> : <EmptyState icon={<PackageOpen />} title="Ingen viner passer filtrene" text="Juster søket eller nullstill filtrene." action={<button className="secondary-button" onClick={resetFilters}>Nullstill filtre</button>} />}
        </>
      ) : (
        <>
          {canEdit && <div className="history-hint"><Info aria-hidden="true" /><span><b>{consumed.filter((item) => !item.rating).length} uvurderte viner</b><small>Legg til en vurdering når det passer.</small></span></div>}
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

function accountingActivityCopy(activity: AccountingActivity): string {
  return activity.kind === "added" ? "Lagt til" : "Drukket";
}

function accountingBottleCopy(quantity: number): string {
  return `${quantity} ${quantity === 1 ? "flaske" : "flasker"}`;
}

function AccountingChart({ points, activities, onSelectActivity }: {
  points: AccountingPoint[];
  activities: AccountingActivity[];
  onSelectActivity: (activity: AccountingActivity) => void;
}) {
  const markerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeMarkerIndex, setActiveMarkerIndex] = useState(0);
  const [hoveredActivityId, setHoveredActivityId] = useState<string | null>(null);
  const [dismissedTooltipId, setDismissedTooltipId] = useState<string | null>(null);
  const safeActiveMarkerIndex = Math.min(activeMarkerIndex, Math.max(0, activities.length - 1));
  useEffect(() => {
    if (!hoveredActivityId) return;
    const dismissHoveredTooltip = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDismissedTooltipId(hoveredActivityId);
    };
    document.addEventListener("keydown", dismissHoveredTooltip);
    return () => document.removeEventListener("keydown", dismissHoveredTooltip);
  }, [hoveredActivityId]);
  const width = 720;
  const plot = { left: 64, right: 18, top: 18, height: 200 };
  const plotWidth = width - plot.left - plot.right;
  const maximum = Math.max(1, ...points.flatMap((point) => [point.inventoryValueNokOre, point.consumedValueNokOre]));
  const x = (index: number) => plot.left + (points.length === 1 ? plotWidth / 2 : index / (points.length - 1) * plotWidth);
  const y = (value: number) => plot.top + plot.height - value / maximum * plot.height;
  const line = (key: "inventoryValueNokOre" | "consumedValueNokOre") => points.map((point, index) => `${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");
  const ticks = [1, 0.5, 0];
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const hasValue = maximum > 1;

  if (!hasValue && activities.length === 0) {
    return <div className="accounting-chart-empty"><ChartLine aria-hidden="true" /><b>Grafen fylles når priser registreres</b><p>Legg inn kjøpspris på nye flasker for å følge verdien måned for måned.</p></div>;
  }

  const activityX = (activity: AccountingActivity) => {
    const monthIndex = points.findIndex((point) => point.month === activity.date.slice(0, 7));
    const center = x(Math.max(0, monthIndex));
    const monthStart = monthIndex <= 0 ? plot.left : (x(monthIndex - 1) + center) / 2;
    const monthEnd = monthIndex < 0 || monthIndex >= points.length - 1 ? width - plot.right : (center + x(monthIndex + 1)) / 2;
    const [year, month, day] = activity.date.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dayFraction = (day - 0.5) / daysInMonth;
    return Math.max(plot.left, Math.min(width - plot.right, monthStart + (monthEnd - monthStart) * dayFraction));
  };

  const markerSeparation = 66;
  const layoutKind = (kind: AccountingActivity["kind"]) => {
    const kindActivities = activities.filter((activity) => activity.kind === kind);
    const activityById = new Map(kindActivities.map((activity) => [activity.id, activity]));
    return layoutAccountingActivityMarkers(
      kindActivities.map((activity) => ({ id: activity.id, x: activityX(activity) })),
      markerSeparation,
    ).map((marker) => ({ ...marker, activity: activityById.get(marker.id)! }));
  };
  const addedLayout = layoutKind("added");
  const consumedLayout = layoutKind("consumed");
  const addedRows = Math.max(1, ...addedLayout.map((item) => item.row + 1));
  const consumedRows = Math.max(1, ...consumedLayout.map((item) => item.row + 1));
  const addedStartY = plot.top + plot.height + 34;
  const consumedStartY = addedStartY + addedRows * markerSeparation;
  const monthLabelY = consumedStartY + consumedRows * markerSeparation + 18;
  const height = monthLabelY + 14;
  const positions = new Map([
    ...addedLayout.map((item) => [item.activity.id, { x: item.x, y: addedStartY + item.row * markerSeparation }] as const),
    ...consumedLayout.map((item) => [item.activity.id, { x: item.x, y: consumedStartY + item.row * markerSeparation }] as const),
  ]);

  const moveMarkerFocus = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = Math.min(activities.length - 1, index + 1);
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = Math.max(0, index - 1);
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = activities.length - 1;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissedTooltipId(activities[index]?.id ?? null);
      return;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      setActiveMarkerIndex(nextIndex);
      markerRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="accounting-chart-wrap">
      <div className="accounting-chart-canvas">
        <svg className="accounting-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Linjegraf med lagerverdi ved månedsslutt og verdien av vin drukket hver måned">
          {hasValue ? <>
            {ticks.map((tick) => {
              const tickY = y(maximum * tick);
              return <g key={tick}><line className="accounting-chart__grid" x1={plot.left} x2={width - plot.right} y1={tickY} y2={tickY} /><text className="accounting-chart__axis" x={plot.left - 10} y={tickY + 4} textAnchor="end">{displayCompactAccountingValue(maximum * tick)}</text></g>;
            })}
            <polyline className="accounting-chart__line accounting-chart__line--inventory" points={line("inventoryValueNokOre")} />
            <polyline className="accounting-chart__line accounting-chart__line--consumed" points={line("consumedValueNokOre")} />
          </> : <g className="accounting-chart__no-values"><ChartLine x={width / 2 - 12} y={82} width="24" height="24" aria-hidden="true" /><text x={width / 2} y={124} textAnchor="middle">Ingen priser registrert ennå</text></g>}
          <text className="accounting-chart__activity-label" x={plot.left - 10} y={addedStartY + 4} textAnchor="end">Lagt til</text>
          {Array.from({ length: addedRows }, (_, row) => <line className="accounting-chart__activity-rail accounting-chart__activity-rail--added" x1={plot.left} x2={width - plot.right} y1={addedStartY + row * markerSeparation} y2={addedStartY + row * markerSeparation} key={`added-rail-${row}`} />)}
          <text className="accounting-chart__activity-label" x={plot.left - 10} y={consumedStartY + 4} textAnchor="end">Drukket</text>
          {Array.from({ length: consumedRows }, (_, row) => <line className="accounting-chart__activity-rail accounting-chart__activity-rail--consumed" x1={plot.left} x2={width - plot.right} y1={consumedStartY + row * markerSeparation} y2={consumedStartY + row * markerSeparation} key={`consumed-rail-${row}`} />)}
          {labelIndexes.map((index) => <text className="accounting-chart__axis accounting-chart__axis--month" key={points[index].month} x={x(index)} y={monthLabelY} textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>{displayAccountingMonth(points[index].month, true)}</text>)}
        </svg>
        <div className="accounting-event-layer" aria-label="Flaskeaktiviteter">
          {activities.map((activity, index) => {
            const position = positions.get(activity.id) ?? { x: activityX(activity), y: addedStartY };
            const tooltipId = `accounting-activity-tooltip-${index}`;
            const visibleWines = activity.wines.slice(0, 2);
            const moreWines = activity.wines.length - visibleWines.length;
            const placement = position.x < width * 0.3 ? "start" : position.x > width * 0.7 ? "end" : "middle";
            const wineSummary = activity.wines.map((wine) => `${wine.name} ${wine.vintage}, ${accountingBottleCopy(wine.quantity)}`).join(". ");
            return <button
              ref={(element) => { markerRefs.current[index] = element; }}
              className={`accounting-event-marker accounting-event-marker--${activity.kind}${dismissedTooltipId === activity.id ? " is-tooltip-dismissed" : ""}`}
              style={{ left: `${position.x / width * 100}%`, top: `${position.y / height * 100}%` }}
              type="button"
              tabIndex={index === safeActiveMarkerIndex ? 0 : -1}
              onClick={() => { setActiveMarkerIndex(index); onSelectActivity(activity); }}
              onFocus={() => { setActiveMarkerIndex(index); setDismissedTooltipId(null); }}
              onMouseEnter={() => { setHoveredActivityId(activity.id); setDismissedTooltipId(null); }}
              onMouseLeave={() => { setHoveredActivityId(null); setDismissedTooltipId(null); }}
              onKeyDown={(event) => moveMarkerFocus(event, index)}
              aria-label={`${accountingActivityCopy(activity)} ${accountingBottleCopy(activity.quantity)} ${displayDate(activity.date)}. ${wineSummary}`}
              aria-describedby={tooltipId}
              key={activity.id}
            >
              <span className="accounting-event-marker__dot" aria-hidden="true">{activity.kind === "added" ? <Plus /> : <WineIcon />}</span>
              {activity.quantity > 1 && <span className="accounting-event-marker__count" aria-hidden="true">{activity.quantity}</span>}
              <span className={`accounting-event-tooltip accounting-event-tooltip--${placement}`} id={tooltipId} role="tooltip">
                <b>{displayDate(activity.date)}</b>
                <span>{accountingActivityCopy(activity)} · {accountingBottleCopy(activity.quantity)} · {activity.wines.length} {activity.wines.length === 1 ? "vin" : "viner"}</span>
                {visibleWines.map((wine) => <span className="accounting-event-tooltip__wine" key={wine.vintageId}>{wine.name} {wine.vintage}{wine.quantity > 1 ? ` ×${wine.quantity}` : ""}</span>)}
                {moreWines > 0 && <span>… og {moreWines} {moreWines === 1 ? "vin til" : "viner til"}</span>}
                <em>Velg for detaljer</em>
              </span>
            </button>;
          })}
        </div>
      </div>
    </div>
  );
}

function dateInputValue(value: string): string {
  const candidate = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
  return isValidPurchaseDate(candidate) ? candidate : "";
}

function BottleInfoCard({ bottle, index, canEdit, action, refresh }: { bottle: AvailableBottle; index: number; canEdit: boolean; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const initialDetails = useMemo(() => ({
    purchaseDate: dateInputValue(bottle.purchaseDate),
    addedDate: dateInputValue(bottle.addedAt),
    purchasePrice: formatPurchasePriceInput(bottle.priceNokOre),
  }), [bottle.addedAt, bottle.priceNokOre, bottle.purchaseDate]);
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(initialDetails);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const inputId = `bottle-details-${bottle.bottleId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const changed = details.purchaseDate !== initialDetails.purchaseDate
    || details.addedDate !== initialDetails.addedDate
    || details.purchasePrice !== initialDetails.purchasePrice;

  const finishEditing = () => {
    setEditing(false);
    window.requestAnimationFrame(() => editButtonRef.current?.focus({ preventScroll: true }));
  };

  const startEditing = () => {
    setDetails(initialDetails);
    setError(null);
    setEditing(true);
    window.requestAnimationFrame(() => firstInputRef.current?.focus({ preventScroll: true }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValidPurchaseDate(details.purchaseDate) || !isValidPurchaseDate(details.addedDate)) {
      setError("Velg en gyldig kjøpsdato og dato for når flasken ble lagt til.");
      return;
    }
    if (!isValidPurchasePrice(details.purchasePrice)) {
      setError("Skriv en positiv pris med maks fem sifre og to desimaler, eller la feltet stå tomt.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await action({
        action: "updateBottleDetails",
        bottleId: bottle.bottleId,
        purchaseDate: details.purchaseDate,
        addedDate: details.addedDate,
        purchasePrice: details.purchasePrice,
      });
      await refresh(true);
      finishEditing();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Flaskeopplysningene kunne ikke lagres.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setDetails(initialDetails);
    setError(null);
    finishEditing();
  };

  return (
    <article className={`bottle-info-card ${editing ? "is-editing" : ""}`}>
      <div className="bottle-info-card__heading">
        <span><b>Flaske {index + 1}</b><small>{displayPrice(bottle.priceNokOre)}</small></span>
        {canEdit && !editing && <button ref={editButtonRef} className="text-button bottle-price-edit-button" type="button" onClick={startEditing} aria-label={`Rediger opplysninger for flaske ${index + 1}`}><Pencil aria-hidden="true" /> Rediger flaske</button>}
      </div>
      <dl><div><dt>Kjøpt</dt><dd>{displayDate(bottle.purchaseDate)}</dd></div><div><dt>Lagt til</dt><dd>{displayDate(bottle.addedAt)} av {bottle.addedBy}</dd></div></dl>
      {editing && <form className="bottle-price-form bottle-details-form" onSubmit={save} aria-busy={busy}>
        <div className="bottle-details-form__grid">
          <label htmlFor={`${inputId}-purchase-date`}>Kjøpsdato<input ref={firstInputRef} id={`${inputId}-purchase-date`} type="date" value={details.purchaseDate} onChange={(event) => { setDetails((current) => ({ ...current, purchaseDate: event.target.value })); setError(null); }} required aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} /></label>
          <label htmlFor={`${inputId}-added-date`}>Lagt til<input id={`${inputId}-added-date`} type="date" value={details.addedDate} onChange={(event) => { setDetails((current) => ({ ...current, addedDate: event.target.value })); setError(null); }} required aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} /></label>
          <label className="full-field" htmlFor={`${inputId}-price`}>Pris per flaske (NOK)<span className="price-input"><input id={`${inputId}-price`} inputMode="decimal" value={details.purchasePrice} onChange={(event) => { const next = event.target.value; if (isPartialPurchasePrice(next)) { setDetails((current) => ({ ...current, purchasePrice: next })); setError(null); } }} placeholder="0,00" aria-invalid={Boolean(error)} aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`} /><span>kr</span></span></label>
        </div>
        <small className="bottle-price-form__hint" id={hintId}>Pris kan stå tom. Registrert av {bottle.addedBy}.</small>
        {error && <p className="purchase-fields__error" id={errorId} role="alert">{error}</p>}
        <div className="bottle-details-form__actions">
          <button className="text-button" type="button" onClick={cancel} disabled={busy}>Avbryt</button>
          <button className="primary-button" disabled={busy || !changed}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Lagre</button>
        </div>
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

function AccountingActivityDialog({ activity, onClose }: { activity: AccountingActivity; onClose: () => void }) {
  const actionCopy = accountingActivityCopy(activity);
  const actorCopy = activity.kind === "added" ? "Lagt til av" : "Drukket av";
  return (
    <Modal title={`${actionCopy} ${displayDate(activity.date)}`} onClose={onClose} className="accounting-activity-modal">
      <div className="accounting-activity-dialog">
        <header className={`accounting-activity-summary accounting-activity-summary--${activity.kind}`}>
          <span className="accounting-activity-summary__icon">{activity.kind === "added" ? <Plus aria-hidden="true" /> : <WineIcon aria-hidden="true" />}</span>
          <div><span className="eyebrow">{actionCopy}</span><h3>{accountingBottleCopy(activity.quantity)}</h3><p>{activity.wines.length} {activity.wines.length === 1 ? "vin" : "ulike viner"} denne dagen</p></div>
          <strong>{activity.valueNokOre > 0 ? displayAccountingValue(activity.valueNokOre) : "Ingen pris"}</strong>
        </header>
        {activity.unpricedQuantity > 0 && <p className="accounting-activity-price-note"><Info aria-hidden="true" /> {activity.unpricedQuantity} {activity.unpricedQuantity === 1 ? "flaske mangler pris" : "flasker mangler pris"}. Summen viser bare kjente priser.</p>}
        <ul className="accounting-activity-wines" aria-label={`${actionCopy} denne dagen`}>
          {activity.wines.map((wine) => <li key={wine.vintageId}>
            <WineArtwork wine={wine} size="small" />
            <div className="accounting-activity-wine-copy">
              <span><b>{wine.name}</b><mark>×{wine.quantity}</mark></span>
              <small>{wine.vintage} · {wine.producer || "Produsent ikke oppgitt"}</small>
              <em>{actorCopy} {wine.actors.length ? wine.actors.join(", ") : "ukjent bruker"}</em>
            </div>
            <div className="accounting-activity-wine-value">
              <b>{wine.valueNokOre > 0 ? displayAccountingValue(wine.valueNokOre) : "—"}</b>
              {wine.unpricedQuantity > 0 && <small>{wine.unpricedQuantity} uten pris</small>}
            </div>
          </li>)}
        </ul>
      </div>
    </Modal>
  );
}

function WineAccounting({ data, canEdit, action, refresh }: { data: AppData; canEdit: boolean; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void> }) {
  const [period, setPeriod] = useState<AccountingPeriod>("all");
  const [showUnpriced, setShowUnpriced] = useState(false);
  const [selectedActivity, setSelectedActivity] = useState<AccountingActivity | null>(null);
  const allPoints = useMemo(() => buildAccountingTimeline(data.accounting.monthly), [data.accounting.monthly]);
  const points = useMemo(() => filterAccountingTimeline(allPoints, period), [allPoints, period]);
  const activities = useMemo(() => filterAccountingActivities(data.accounting.activities ?? [], points), [data.accounting.activities, points]);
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
      <div className="accounting-chart-heading"><div><b>Beløp og aktivitet</b><small>Linjene viser månedsverdier. Prikkene viser når flasker ble lagt til eller drukket.</small></div><div className="accounting-legend" aria-label="Forklaring"><span><i className="inventory" /> På lager</span><span><i className="consumed" /> Drukket verdi</span><span><i className="added-event" /> Lagt til</span><span><i className="consumed-event" /> Drukket</span></div></div>
      <AccountingChart points={points} activities={activities} onSelectActivity={setSelectedActivity} />
      {unpricedCount > 0 && <div className="accounting-note"><Info aria-hidden="true" /><span><b>{unpricedCount} {unpricedCount === 1 ? "flaske mangler" : "flasker mangler"} pris</b><small>Disse er ikke med i beløpene ennå.</small></span>{canEdit && <button className="secondary-button secondary-button--compact" type="button" onClick={() => setShowUnpriced(true)}>Finn flaskene</button>}</div>}
      {showUnpriced && <UnpricedBottlesDialog bottles={data.accounting.unpricedBottles} action={action} refresh={refresh} onClose={() => setShowUnpriced(false)} />}
      {selectedActivity && <AccountingActivityDialog activity={selectedActivity} onClose={() => setSelectedActivity(null)} />}
    </section>
  );
}

function ProfileScreen({ data, canEdit, isOwner, action, refresh, view, onOpenTags, onBackFromTags, onShowTaggedWines, theme, setTheme, canInstall, onInstall, onSwitch, onCreate, switching }: {
  data: AppData;
  canEdit: boolean;
  isOwner: boolean;
  action: <T>(payload: Record<string, unknown>) => Promise<T>;
  refresh: (quiet?: boolean) => Promise<void>;
  view: ProfileView;
  onOpenTags: () => void;
  onBackFromTags: () => void;
  onShowTaggedWines: (tagId: string) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  canInstall: boolean;
  onInstall: () => Promise<void>;
  onSwitch: (cellarId: string) => Promise<void>;
  onCreate: () => void;
  switching: boolean;
}) {
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<ShareAccessRole>("member");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<Member | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberStatus, setMemberStatus] = useState("");
  const tagCardRef = useRef<HTMLButtonElement | null>(null);
  const profileScrollPositionRef = useRef(0);
  const tagSummary = countTags(data.tags);
  const createInvite = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      const result = await action<{ token: string }>({ action: "invite", email, role: inviteRole });
      setInviteLink(`${window.location.origin}/?invite=${result.token}`);
    } finally { setBusy(false); }
  };
  const copy = async () => { if (!inviteLink) return; await navigator.clipboard.writeText(inviteLink); setCopied(true); window.setTimeout(() => setCopied(false), 1800); };
  const changeMemberRole = async (member: Member, role: ShareAccessRole) => {
    if (!isOwner || member.role === "owner" || member.role === role) return;
    setBusyMemberId(member.id);
    setMemberError(null);
    setMemberStatus("");
    try {
      await action({ action: "updateMemberRole", memberId: member.id, role });
      await refresh(true);
      setMemberStatus(`${member.displayName} har nå tilgangsnivået «${accessRoleLabel(role)}».`);
    } catch (caught) {
      setMemberError(caught instanceof Error ? caught.message : "Tilgangen kunne ikke endres.");
    } finally {
      setBusyMemberId(null);
    }
  };
  const removeMember = async () => {
    const member = removeMemberTarget;
    if (!member || !isOwner || member.role === "owner") return;
    setBusyMemberId(member.id);
    setMemberError(null);
    setMemberStatus("");
    try {
      await action({ action: "removeMember", memberId: member.id });
      await refresh(true);
      setRemoveMemberTarget(null);
      setMemberStatus(`${member.displayName} har ikke lenger tilgang til vinskapet.`);
    } catch (caught) {
      setMemberError(caught instanceof Error ? caught.message : "Tilgangen kunne ikke fjernes.");
    } finally {
      setBusyMemberId(null);
    }
  };
  const openTags = () => {
    profileScrollPositionRef.current = window.scrollY;
    onOpenTags();
  };
  const closeTags = () => {
    onBackFromTags();
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: profileScrollPositionRef.current, behavior: "auto" });
      tagCardRef.current?.focus({ preventScroll: true });
    });
  };

  if (view === "tags" && canEdit) {
    return (
      <TagManagerScreen
        key={data.cellar?.id}
        tags={data.tags}
        cellarName={data.cellar?.name ?? "Aktivt vinskap"}
        action={action}
        refresh={refresh}
        onBack={closeTags}
        onShowTaggedWines={onShowTaggedWines}
      />
    );
  }

  return (
    <div className="page profile-page">
      <header className="page-heading"><div><span className="eyebrow">Konto og innstillinger</span><h1>Profil</h1><p>Her kan du bytte vinskap, invitere andre og rydde i merkelappene.</p></div></header>
      <div className="profile-grid">
        {canInstall && <section className="profile-card install-card"><div className="card-title"><span><Download /></span><div><span className="eyebrow">På denne enheten</span><h2>Bruk Vinskapet som app</h2></div></div><p>Åpne Vinskapet direkte fra startskjermen og få en mer app-lignende opplevelse.</p><button className="primary-button" type="button" onClick={() => void onInstall()}><Download /> Installer app</button></section>}
        <section className="profile-card account-card"><span className="large-avatar">{data.user.displayName.slice(0, 1).toUpperCase()}</span><div><span className="eyebrow">Din konto</span><h2>{data.user.displayName}</h2><p>{data.user.email}</p>{data.user.isDemo && <span className="demo-badge">Prøvevinskap</span>}</div><a className="secondary-button" href="/signout-with-chatgpt?return_to=%2F">Logg ut</a></section>
        <WineAccounting data={data} canEdit={canEdit} action={action} refresh={refresh} />
        <section className="profile-card cellars-card">
          <div className="card-title"><span><WineIcon /></span><div><span className="eyebrow">Vinskap</span><h2>Dine vinskap</h2></div></div>
          <p>Velg hvilket vinskap du vil bruke. Haken viser hvilket som er aktivt.</p>
          <ul className="cellar-list" aria-label="Vinskap du har tilgang til">
            {data.cellars.map((cellar) => {
              const selected = cellar.id === data.cellar?.id;
              return (
                <li key={cellar.id}>
                  <button type="button" className={selected ? "selected" : ""} onClick={() => void onSwitch(cellar.id)} disabled={switching} aria-current={selected ? "true" : undefined}>
                    <span className="cellar-list__icon"><WineIcon aria-hidden="true" /></span>
                    <span><b>{cellar.name}</b><small>Eier: {cellar.ownerDisplayName}{cellar.createdBy === data.user.id ? " (deg)" : ""}</small></span>
                    {selected ? <span className="cellar-list__active"><Check aria-hidden="true" />Aktivt</span> : <ChevronRight aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <button className="secondary-button cellar-create-button" type="button" onClick={onCreate}><Plus /> Opprett nytt vinskap</button>
        </section>
        <section className="profile-card members-card" aria-labelledby="members-card-title">
          <div className="card-title"><span><UsersRound aria-hidden="true" /></span><div><span className="eyebrow">Tilgang</span><h2 id="members-card-title">Medlemmer</h2></div></div>
          <p className="members-card__context">{data.cellar?.name} · {data.members.length === 1 ? "1 person" : `${data.members.length} personer`}</p>
          <ul className="member-list" aria-label={`Medlemmer i ${data.cellar?.name ?? "vinskapet"}`}>
            {[...data.members]
              .sort((left, right) => Number(right.id === data.cellar?.createdBy) - Number(left.id === data.cellar?.createdBy))
              .map((member) => {
                const memberIsOwner = member.id === data.cellar?.createdBy;
                return (
                  <li key={member.id}>
                    <span className="avatar">{member.displayName.slice(0, 1).toUpperCase()}</span>
                    <span><b>{member.displayName}</b><small>{member.email}</small></span>
                    <span className="member-list__badges">
                      {isOwner && !memberIsOwner ? <><label className="member-access-control"><span className="sr-only">Tilgang for {member.displayName}</span><select value={member.role === "viewer" ? "viewer" : "member"} disabled={busyMemberId === member.id} onChange={(event) => void changeMemberRole(member, event.target.value as ShareAccessRole)}><option value="member">Kan administrere</option><option value="viewer">Kun visning</option></select>{busyMemberId === member.id && <LoaderCircle className="spin" aria-hidden="true" />}</label><button className="icon-button member-remove-button" type="button" onClick={() => { setMemberError(null); setMemberStatus(""); setRemoveMemberTarget(member); }} disabled={busyMemberId !== null} aria-label={`Fjern tilgang for ${member.displayName}`}><Trash2 aria-hidden="true" /></button></> : <em className={memberIsOwner ? "member-list__owner" : member.role === "viewer" ? "member-list__viewer" : ""}>{accessRoleLabel(memberIsOwner ? "owner" : member.role)}</em>}
                      {member.id === data.user.id && <em className="member-list__self">Deg</em>}
                    </span>
                  </li>
                );
              })}
          </ul>
          {memberError && <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" />{memberError}</p>}
          {memberStatus && <p className="sr-only" role="status" aria-live="polite">{memberStatus}</p>}
        </section>
        {removeMemberTarget && <Modal title="Fjern medlem" onClose={() => setRemoveMemberTarget(null)} closeDisabled={busyMemberId === removeMemberTarget.id} className="member-remove-modal">
          <div className="member-remove-dialog">
            <div className="danger"><Trash2 aria-hidden="true" /><span><b>Fjern {removeMemberTarget.displayName}?</b><p>{removeMemberTarget.email} mister umiddelbart all tilgang til «{data.cellar?.name}». Personen kan få tilgang igjen gjennom en ny invitasjon.</p></span></div>
            {memberError && <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" />{memberError}</p>}
            <div className="button-row"><button className="secondary-button" type="button" onClick={() => setRemoveMemberTarget(null)} disabled={busyMemberId === removeMemberTarget.id}>Avbryt</button><button className="danger-button" type="button" onClick={() => void removeMember()} disabled={busyMemberId === removeMemberTarget.id}>{busyMemberId === removeMemberTarget.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Fjern tilgang</button></div>
          </div>
        </Modal>}
        <section className="profile-card theme-card"><div className="card-title"><span>{theme === "dark" ? <Moon /> : <Sun />}</span><div><span className="eyebrow">Utseende</span><h2>Velg tema</h2></div></div><div className="theme-choice" role="group" aria-label="Velg lyst eller mørkt tema"><button type="button" className={theme === "light" ? "selected" : ""} aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun /><span><b>Lyst</b><small>Rolig og luftig</small></span>{theme === "light" && <Check />}</button><button type="button" className={theme === "dark" ? "selected" : ""} aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon /><span><b>Mørkt</b><small>Behagelig i dempet lys</small></span>{theme === "dark" && <Check />}</button></div></section>
        {canEdit ? <button ref={tagCardRef} className="profile-card tag-library-card" type="button" onClick={openTags} aria-label={`Administrer merkelapper. ${tagSummary.total} totalt, ${tagSummary.unused} uten viner.`}>
          <div className="card-title"><span><Tags aria-hidden="true" /></span><div className="tag-library-card__title"><span className="eyebrow">Organisering</span><strong>Merkelapper</strong></div></div>
          <span className="tag-library-card__summary"><b>{tagSummary.total} {tagSummary.total === 1 ? "merkelapp" : "merkelapper"}</b><small>{tagSummary.total === 0 ? "Ingen opprettet ennå" : tagSummary.unused ? `${tagSummary.unused} uten viner` : "Alle er i bruk"}</small></span>
          <span className="tag-library-card__action">Administrer <ChevronRight aria-hidden="true" /></span>
        </button> : <section className="profile-card tag-library-card tag-library-card--read-only"><div className="card-title"><span><Tags aria-hidden="true" /></span><div className="tag-library-card__title"><span className="eyebrow">Organisering</span><strong>Merkelapper</strong></div></div><span className="tag-library-card__summary"><b>{tagSummary.total} {tagSummary.total === 1 ? "merkelapp" : "merkelapper"}</b><small>Merkelappene vises på flaskene</small></span></section>}
        {isOwner && <section className="profile-card invite-card"><div className="card-title"><span><Share2 /></span><div><span className="eyebrow">Inviter et medlem</span><h2>Del vinskapet</h2></div></div><p>Lenken er gyldig i syv dager og kan bare brukes av e-postadressen du oppgir.</p><form onSubmit={createInvite}><label>E-postadresse<input type="email" value={email} onChange={(event) => { setEmail(event.target.value); setInviteLink(null); }} placeholder="navn@eksempel.no" required /></label><fieldset className="permission-choice"><legend>Tilgang</legend><label aria-label="Kan administrere"><input type="radio" name="invite-role" value="member" checked={inviteRole === "member"} onChange={() => { setInviteRole("member"); setInviteLink(null); }} /><span><b>Kan administrere</b><small>Legge til, endre, drikke og fjerne vin</small></span></label><label aria-label="Kun visning"><input type="radio" name="invite-role" value="viewer" checked={inviteRole === "viewer"} onChange={() => { setInviteRole("viewer"); setInviteLink(null); }} /><span><b>Kun visning</b><small>Kan bare se innholdet i vinskapet</small></span></label></fieldset><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" /> : <Share2 />} Lag invitasjon</button></form>{inviteLink && <div className="invite-link" role="status"><CircleCheck /><span><b>Invitasjonen er klar</b><small>{email} får «{accessRoleLabel(inviteRole)}».</small></span><button className="secondary-button" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Kopiert" : "Kopier"}</button></div>}</section>}
        <section className="profile-card data-card"><div className="card-title"><span><RefreshCw /></span><div><span className="eyebrow">Lagring</span><h2>Alt er lagret</h2></div></div><p>Endringene dine lagres automatisk og vises for alle som har tilgang til vinskapet.</p><small>Sist lagret {data.syncedAt ? displayDate(data.syncedAt) : "nå"}</small></section>
      </div>
    </div>
  );
}

function TagManagerScreen({ tags, cellarName, action, refresh, onBack, onShowTaggedWines }: {
  tags: Tag[];
  cellarName: string;
  action: <T>(payload: Record<string, unknown>) => Promise<T>;
  refresh: (quiet?: boolean) => Promise<void>;
  onBack: () => void;
  onShowTaggedWines: (tagId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TagFilter>("all");
  const [sort, setSort] = useState<TagSort>("name");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [menuTag, setMenuTag] = useState<Tag | null>(null);
  const [mergeSource, setMergeSource] = useState<Tag | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Tag | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const createButtonRef = useRef<HTMLButtonElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const resultSummaryRef = useRef<HTMLDivElement | null>(null);
  const counts = useMemo(() => countTags(tags), [tags]);
  const visibleTags = useMemo(() => filterAndSortTags(tags, query, filter, sort), [filter, query, sort, tags]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    const frame = window.requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!creating) return;
    const frame = window.requestAnimationFrame(() => createInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [creating]);

  useEffect(() => {
    if (!editingId) return;
    const frame = window.requestAnimationFrame(() => editInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [editingId]);

  const focusTagActions = (tagId: string) => {
    window.requestAnimationFrame(() => (document.getElementById(`tag-actions-${tagId}`) ?? createButtonRef.current)?.focus());
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const nextName = newName.trim();
    if (!nextName) return;
    const existing = tags.find((tag) => tagNamesMatch(tag.name, nextName));
    if (existing) {
      setError(`Merkelappen «${existing.name}» finnes allerede.`);
      return;
    }
    setCreateBusy(true);
    setError(null);
    try {
      const result = await action<{ tagId: string }>({ action: "createTag", name: nextName });
      await refresh(true);
      setNewName("");
      setCreating(false);
      setStatusMessage(`«${nextName}» ble opprettet.`);
      focusTagActions(result.tagId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke opprette merkelappen.");
    } finally {
      setCreateBusy(false);
    }
  };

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
    const existing = tags.find((tag) => tag.id !== current.id && tagNamesMatch(tag.name, nextName));
    if (existing) {
      setEditingId(null);
      setMergeSource(current);
      setMergeTargetId(existing.id);
      return;
    }

    setBusyId(current.id);
    setError(null);
    try {
      await action({ action: "renameTag", tagId: current.id, name: nextName });
      setEditingId(null);
      await refresh(true);
      setStatusMessage(`«${current.name}» heter nå «${nextName}».`);
      focusTagActions(current.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke endre merkelappen.");
    } finally { setBusyId(null); }
  };

  const remove = async () => {
    const tag = deleteTarget;
    if (!tag) return;
    setBusyId(tag.id);
    setError(null);
    try {
      await action({ action: "deleteTag", tagId: tag.id });
      if (editingId === tag.id) setEditingId(null);
      await refresh(true);
      setDeleteTarget(null);
      setStatusMessage(`«${tag.name}» ble slettet. Vinene er beholdt.`);
      window.requestAnimationFrame(() => resultSummaryRef.current?.focus({ preventScroll: true }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke slette merkelappen.");
    } finally { setBusyId(null); }
  };

  const openMerge = (tag: Tag) => {
    const firstTarget = tags.find((candidate) => candidate.id !== tag.id);
    setMenuTag(null);
    setMergeSource(tag);
    setMergeTargetId(firstTarget?.id ?? "");
    setError(null);
  };

  const merge = async (event: FormEvent) => {
    event.preventDefault();
    if (!mergeSource || !mergeTargetId) return;
    const target = tags.find((tag) => tag.id === mergeTargetId);
    if (!target) return;
    setBusyId(mergeSource.id);
    setError(null);
    try {
      await action({ action: "mergeTags", sourceTagId: mergeSource.id, targetTagId: target.id });
      await refresh(true);
      setMergeSource(null);
      setStatusMessage(`«${mergeSource.name}» ble slått sammen med «${target.name}».`);
      focusTagActions(target.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Kunne ikke slå sammen merkelappene.");
    } finally {
      setBusyId(null);
    }
  };

  const resetResults = () => {
    setQuery("");
    setFilter("all");
  };

  return (
    <div className="page tag-manager-page">
      <button className="tag-manager-back" type="button" onClick={onBack}><ArrowLeft aria-hidden="true" /> Profil</button>
      <header className="page-heading tag-manager-heading">
        <div><span className="eyebrow">{cellarName}</span><h1 ref={headingRef} tabIndex={-1}>Merkelapper</h1><p>Opprett, finn og rydd i merkelappene for dette vinskapet.</p></div>
        <button ref={createButtonRef} className={creating ? "secondary-button" : "primary-button"} type="button" aria-expanded={creating} aria-controls="tag-create-panel" onClick={() => { setCreating((current) => !current); setError(null); }}>
          {creating ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />} {creating ? "Lukk" : "Ny merkelapp"}
        </button>
      </header>

      {creating && <form className="profile-card tag-create-panel" id="tag-create-panel" onSubmit={create}>
        <div><span className="eyebrow">Ny merkelapp</span><h2>Hva skal den hete?</h2><p>Du kan tilordne den til viner etterpå.</p></div>
        <label htmlFor="tag-create-name">Navn</label>
        <div className="tag-create-panel__controls"><input ref={createInputRef} id="tag-create-name" value={newName} onChange={(event) => { setNewName(event.target.value); setError(null); }} placeholder="F.eks. Må kjøpes igjen" maxLength={60} /><button className="primary-button" disabled={!newName.trim() || createBusy}>{createBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} Opprett</button></div>
      </form>}

      <section className="tag-manager-toolbar" aria-label="Finn og sorter merkelapper">
        <label className="tag-manager-search" htmlFor="tag-manager-search"><span>Søk i merkelapper</span><span className="search-field"><Search aria-hidden="true" /><input id="tag-manager-search" type="search" value={query} onChange={(event) => { setQuery(event.target.value); setError(null); }} placeholder="Søk etter navn" /></span></label>
        <div className="tag-manager-filter" role="group" aria-label="Filtrer merkelapper">
          <button type="button" className={filter === "all" ? "selected" : ""} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setError(null); }}>Alle <span>{counts.total}</span></button>
          <button type="button" className={filter === "used" ? "selected" : ""} aria-pressed={filter === "used"} onClick={() => { setFilter("used"); setError(null); }}>I bruk <span>{counts.used}</span></button>
          <button type="button" className={filter === "unused" ? "selected" : ""} aria-pressed={filter === "unused"} onClick={() => { setFilter("unused"); setError(null); }}>Ubrukte <span>{counts.unused}</span></button>
        </div>
        <label className="tag-manager-sort">Sorter<select value={sort} onChange={(event) => setSort(event.target.value as TagSort)}><option value="name">Navn A–Å</option><option value="usage">Mest brukt</option></select><ChevronDown aria-hidden="true" /></label>
      </section>

      <div ref={resultSummaryRef} className="result-summary tag-manager-results" tabIndex={-1} aria-live="polite"><p className="result-count">Viser {visibleTags.length} av {counts.total}</p>{(query || filter !== "all") && <button className="text-button" type="button" onClick={resetResults}><RotateCcw aria-hidden="true" /> Nullstill</button>}</div>
      {visibleTags.length ? <ul className="tag-manager-list">
        {visibleTags.map((tag) => <li className="tag-manager-row" key={tag.id}>
          {editingId === tag.id ? <form className="tag-manager-edit" onSubmit={save}>
            <span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />
            <label htmlFor={`tag-name-${tag.id}`}>Nytt navn</label>
            <input ref={editInputRef} id={`tag-name-${tag.id}`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
            <div className="tag-manager-edit__actions"><button className="secondary-button" type="button" onClick={() => { setEditingId(null); focusTagActions(tag.id); }}>Avbryt</button><button className="primary-button" disabled={!name.trim() || busyId === tag.id}>{busyId === tag.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Lagre</button></div>
          </form> : <>
            <span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />
            <span className="tag-manager-row__copy"><b>{tag.name}</b>{tag.wineCount > 0 ? <button type="button" onClick={() => onShowTaggedWines(tag.id)} aria-label={`Vis ${tag.wineCount} ${tag.wineCount === 1 ? "vin" : "viner"} med merkelappen ${tag.name}`}>{tag.wineCount} {tag.wineCount === 1 ? "vin" : "viner"}</button> : <small>Ingen viner</small>}</span>
            <button id={`tag-actions-${tag.id}`} className="icon-button tag-manager-row__menu" type="button" onClick={() => setMenuTag(tag)} disabled={busyId !== null} aria-label={`Handlinger for merkelappen ${tag.name}`}>{busyId === tag.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <Ellipsis aria-hidden="true" />}</button>
          </>}
        </li>)}
      </ul> : <div className="tag-manager-empty"><Tags aria-hidden="true" /><h2>{tags.length ? "Ingen merkelapper passer" : "Ingen merkelapper ennå"}</h2><p>{tags.length ? "Juster søket eller nullstill filtrene." : "Opprett den første merkelappen for dette vinskapet."}</p>{tags.length ? <button className="secondary-button" type="button" onClick={resetResults}>Nullstill søk og filter</button> : <button className="primary-button" type="button" onClick={() => { setCreating(true); window.requestAnimationFrame(() => document.getElementById("tag-create-name")?.focus()); }}><Plus aria-hidden="true" /> Opprett første merkelapp</button>}</div>}
      {error && <p className="form-error tag-manager-error" role="alert"><AlertTriangle aria-hidden="true" />{error}</p>}
      <p className="sr-only" aria-live="polite">{statusMessage}</p>

      {menuTag && <Modal title={`Handlinger for ${menuTag.name}`} onClose={() => setMenuTag(null)} className="tag-action-modal">
        <div className="tag-action-sheet">
          <button type="button" onClick={() => { const tag = menuTag; setMenuTag(null); startEditing(tag); }}><Pencil aria-hidden="true" /><span><b>Gi nytt navn</b><small>Endre navnet overalt</small></span><ChevronRight aria-hidden="true" /></button>
          <button type="button" onClick={() => openMerge(menuTag)} disabled={tags.length < 2}><GitMerge aria-hidden="true" /><span><b>Slå sammen</b><small>Flytt vinene til en annen merkelapp</small></span><ChevronRight aria-hidden="true" /></button>
          <button className="danger" type="button" onClick={() => { const tag = menuTag; setMenuTag(null); setError(null); setDeleteTarget(tag); }}><Trash2 aria-hidden="true" /><span><b>Slett</b><small>Vinene blir ikke slettet</small></span><ChevronRight aria-hidden="true" /></button>
        </div>
      </Modal>}

      {mergeSource && <Modal title="Slå sammen merkelapper" onClose={() => setMergeSource(null)} closeDisabled={busyId === mergeSource.id} className="tag-confirm-modal">
        <form className="tag-confirm-dialog" onSubmit={merge}>
          <div><GitMerge aria-hidden="true" /><span><b>Flytt alt fra «{mergeSource.name}»</b><p>Alle tilknyttede viner får merkelappen du velger under. «{mergeSource.name}» slettes etterpå, men ingen viner blir slettet.</p></span></div>
          <label>Slå sammen med<select value={mergeTargetId} onChange={(event) => setMergeTargetId(event.target.value)} required><option value="" disabled>Velg merkelapp</option>{tags.filter((tag) => tag.id !== mergeSource.id).map((tag) => <option value={tag.id} key={tag.id}>{tag.name} · {tag.wineCount} {tag.wineCount === 1 ? "vin" : "viner"}</option>)}</select></label>
          {error && <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" />{error}</p>}
          <div className="button-row"><button className="secondary-button" type="button" onClick={() => setMergeSource(null)} disabled={busyId === mergeSource.id}>Avbryt</button><button className="primary-button" disabled={!mergeTargetId || busyId === mergeSource.id}>{busyId === mergeSource.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <GitMerge aria-hidden="true" />} Slå sammen</button></div>
        </form>
      </Modal>}

      {deleteTarget && <Modal title="Slett merkelapp" onClose={() => setDeleteTarget(null)} closeDisabled={busyId === deleteTarget.id} className="tag-confirm-modal">
        <div className="tag-confirm-dialog">
          <div className="danger"><Trash2 aria-hidden="true" /><span><b>Slett «{deleteTarget.name}»?</b><p>{deleteTarget.wineCount > 0 ? `Merkelappen brukes på ${deleteTarget.wineCount} ${deleteTarget.wineCount === 1 ? "vin" : "viner"} og fjernes fra dem.` : "Merkelappen brukes ikke på noen viner."} Vinene blir ikke slettet.</p></span></div>
          {error && <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" />{error}</p>}
          <div className="button-row"><button className="secondary-button" type="button" onClick={() => setDeleteTarget(null)} disabled={busyId === deleteTarget.id}>Avbryt</button><button className="danger-button" type="button" onClick={() => void remove()} disabled={busyId === deleteTarget.id}>{busyId === deleteTarget.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Slett merkelapp</button></div>
        </div>
      </Modal>}
    </div>
  );
}

const PRODUCT_AI_SOURCES = new Set(["openai_label", "openai_cache"]);
const CORE_PRODUCT_AI_FIELDS = ["name", "producer", "wineType", "country", "region", "grapes", "barcode"];
const CORE_VINTAGE_AI_FIELDS = ["vintage"];
const DRINK_AI_FIELDS = ["drinkStart", "drinkEnd", "drinkExplanation"];
const PROFILE_AI_FIELDS = [
  "foodPairings", "servingStyle", "servingAdvice", "aromas", "flavors", "tastingNote",
  "storageAdvice", "storageTemperatureMinC", "storageTemperatureMaxC",
  "servingTemperatureMinC", "servingTemperatureMaxC",
];

function hasAiManualUpdate(fields: string[] | undefined, relevantFields: string[]): boolean {
  if (!fields?.length) return false;
  const relevant = new Set(relevantFields);
  return fields.some((field) => relevant.has(field));
}

function AiOriginBadge({ manuallyUpdated, className = "" }: { manuallyUpdated: boolean; className?: string }) {
  const explanation = manuallyUpdated
    ? "Opprinnelig generert med AI og senere oppdatert av et medlem."
    : "Opplysningene er generert med AI.";
  return <span className={`profile-ai-badge ${manuallyUpdated ? "profile-ai-badge--updated" : ""} ${className}`.trim()} title={explanation} aria-label={explanation}><Sparkles aria-hidden="true" />{manuallyUpdated ? "AI-generert · manuelt oppdatert" : "AI-generert"}</span>;
}

type WineEditFormState = {
  name: string;
  producer: string;
  vintage: string;
  barcode: string;
  wineType: string;
  country: string;
  region: string;
  grapes: string;
  drinkStart: string;
  drinkEnd: string;
  drinkExplanation: string;
  foodPairings: FoodPairing[];
  servingStyle: ServingStyle;
  servingAdvice: string;
  aromas: string;
  flavors: string;
  tastingNote: string;
  storageAdvice: string;
  storageTemperatureMinC: string;
  storageTemperatureMaxC: string;
  servingTemperatureMinC: string;
  servingTemperatureMaxC: string;
};

function editableNumber(value: number | null): string {
  return value == null ? "" : String(value);
}

function wineEditFormState(wine: Wine): WineEditFormState {
  return {
    name: wine.name,
    producer: wine.producer ?? "",
    vintage: wine.vintage,
    barcode: /^\d{8}$|^\d{12,14}$/.test(wine.barcode) ? wine.barcode : "",
    wineType: wine.wineType,
    country: wine.country ?? "",
    region: wine.region ?? "",
    grapes: wine.grapes.join(", "),
    drinkStart: wine.drinkStart ?? "",
    drinkEnd: wine.drinkEnd ?? "",
    drinkExplanation: wine.drinkExplanation ?? "",
    foodPairings: wine.foodPairings,
    servingStyle: wine.servingStyle,
    servingAdvice: wine.servingAdvice ?? "",
    aromas: wine.aromas.join(", "),
    flavors: wine.flavors.join(", "),
    tastingNote: wine.tastingNote ?? "",
    storageAdvice: wine.storageAdvice ?? "",
    storageTemperatureMinC: editableNumber(wine.storageTemperatureMinC),
    storageTemperatureMaxC: editableNumber(wine.storageTemperatureMaxC),
    servingTemperatureMinC: editableNumber(wine.servingTemperatureMinC),
    servingTemperatureMaxC: editableNumber(wine.servingTemperatureMaxC),
  };
}

function temperatureEditError(minimum: string, maximum: string, label: string): string | null {
  if (!minimum && !maximum) return null;
  if (!minimum || !maximum) return `Fyll ut både laveste og høyeste ${label.toLowerCase()}.`;
  const minC = Number(minimum);
  const maxC = Number(maximum);
  if (!Number.isFinite(minC) || !Number.isFinite(maxC) || minC < -5 || maxC > 35 || minC > maxC) {
    return `${label} må være mellom −5 og 35 °C, med laveste temperatur først.`;
  }
  return null;
}

function wineEditError(form: WineEditFormState): string | null {
  if (!form.name.trim()) return "Vinen må ha et navn.";
  if (!form.vintage.trim()) return "Oppgi årgang, NV eller Ukjent.";
  if ((form.drinkStart && !form.drinkEnd) || (!form.drinkStart && form.drinkEnd) || (form.drinkStart && form.drinkEnd && form.drinkStart > form.drinkEnd)) {
    return "Drikkeperioden må ha gyldig start og slutt.";
  }
  return temperatureEditError(form.storageTemperatureMinC, form.storageTemperatureMaxC, "Oppbevaringstemperatur")
    ?? temperatureEditError(form.servingTemperatureMinC, form.servingTemperatureMaxC, "Serveringstemperatur");
}

function WineEditForm({ wine, busy, error, onClearError, onCancel, onSave }: { wine: Wine; busy: boolean; error: string | null; onClearError: () => void; onCancel: () => void; onSave: (form: WineEditFormState) => void }) {
  const initialForm = useMemo(() => wineEditFormState(wine), [wine]);
  const [form, setForm] = useState(initialForm);
  const [validationError, setValidationError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const unchanged = JSON.stringify(form) === JSON.stringify(initialForm);
  const includesAiContent = PRODUCT_AI_SOURCES.has(wine.dataSource) || wine.profileSource === "openai";

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => nameInputRef.current?.focus({ preventScroll: false }));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const update = <Key extends keyof WineEditFormState,>(key: Key, value: WineEditFormState[Key]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setValidationError(null);
    onClearError();
  };

  const togglePairing = (pairing: FoodPairing) => {
    const selected = form.foodPairings.includes(pairing);
    update("foodPairings", selected
      ? form.foodPairings.filter((item) => item !== pairing)
      : FOOD_PAIRING_OPTIONS.map((option) => option.value).filter((item) => item === pairing || form.foodPairings.includes(item)));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const nextError = wineEditError(form);
    if (nextError) {
      setValidationError(nextError);
      return;
    }
    onSave(form);
  };

  return <form className="edit-form wine-edit-form" onSubmit={submit} aria-busy={busy}>
    <header className="wine-edit-form__intro">
      <span className="eyebrow">Alle vinopplysninger</span>
      <h3>Rediger vinen</h3>
      <p>Endringene gjelder denne vinen og årgangen. Bilde og merkelapper kan fortsatt endres fra detaljvisningen.</p>
    </header>
    {includesAiContent && <div className="ai-edit-note"><Sparkles aria-hidden="true" /><span><b>AI-opprinnelsen blir bevart</b><small>Felt som kom fra AI og endres her, merkes «AI-generert · manuelt oppdatert» etter lagring.</small></span></div>}

    <fieldset className="wine-edit-section">
      <legend>Grunnopplysninger</legend>
      <div className="form-grid">
        <label>Navn<input ref={nameInputRef} value={form.name} onChange={(event) => update("name", event.target.value)} maxLength={160} required /></label>
        <label>Produsent<input value={form.producer} onChange={(event) => update("producer", event.target.value)} maxLength={120} /></label>
        <label>Årgang<input value={form.vintage} onChange={(event) => update("vintage", event.target.value)} placeholder="2022, NV eller Ukjent" maxLength={20} required /></label>
        <label>Vintype<select value={form.wineType} onChange={(event) => update("wineType", event.target.value)}>{Object.entries(wineTypeCopy).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Land<input value={form.country} onChange={(event) => update("country", event.target.value)} maxLength={80} /></label>
        <label>Region<input value={form.region} onChange={(event) => update("region", event.target.value)} maxLength={100} /></label>
        <label className="full-field">Druer<input value={form.grapes} onChange={(event) => update("grapes", event.target.value)} placeholder="For eksempel Syrah, Grenache" /></label>
        <label className="full-field">Strekkode <small className="field-label-hint">valgfritt</small><input inputMode="numeric" value={form.barcode} onChange={(event) => update("barcode", event.target.value.replace(/\s/g, ""))} placeholder="Ingen strekkode registrert" maxLength={14} /></label>
      </div>
    </fieldset>

    <fieldset className="wine-edit-section">
      <legend>Anbefalt drikkeperiode</legend>
      <div className="form-grid">
        <label>Drikk fra<input type="month" value={form.drinkStart} onChange={(event) => update("drinkStart", event.target.value)} /></label>
        <label>Drikk til<input type="month" value={form.drinkEnd} onChange={(event) => update("drinkEnd", event.target.value)} /></label>
        <label className="full-field">Forklaring<textarea rows={3} value={form.drinkExplanation} onChange={(event) => update("drinkExplanation", event.target.value)} maxLength={1000} placeholder="Hvorfor denne perioden anbefales" /></label>
      </div>
    </fieldset>

    <fieldset className="wine-edit-section">
      <legend>Smak og servering</legend>
      <div className="form-grid">
        <fieldset className="edit-pairing-fieldset full-field">
          <legend>Passer godt til</legend>
          <div className="edit-choice-grid">{FOOD_PAIRING_OPTIONS.map((option) => <label className={form.foodPairings.includes(option.value) ? "selected" : ""} key={option.value}><input type="checkbox" checked={form.foodPairings.includes(option.value)} onChange={() => togglePairing(option.value)} /><span>{option.label}</span></label>)}</div>
        </fieldset>
        <label>Serveringsstil<select value={form.servingStyle} onChange={(event) => update("servingStyle", event.target.value as ServingStyle)}>{Object.entries(SERVING_STYLE_COPY).map(([value, copy]) => <option key={value} value={value}>{copy.label}</option>)}</select></label>
        <label>Serveringsråd<textarea rows={3} value={form.servingAdvice} onChange={(event) => update("servingAdvice", event.target.value)} maxLength={500} /></label>
        <label className="full-field">Aromaer<input value={form.aromas} onChange={(event) => update("aromas", event.target.value)} placeholder="Skill flere med komma" /></label>
        <label className="full-field">Smaker<input value={form.flavors} onChange={(event) => update("flavors", event.target.value)} placeholder="Skill flere med komma" /></label>
        <label className="full-field">Analyse av vinen<textarea rows={4} value={form.tastingNote} onChange={(event) => update("tastingNote", event.target.value)} maxLength={1200} /></label>
      </div>
    </fieldset>

    <fieldset className="wine-edit-section">
      <legend>Oppbevaring og temperatur</legend>
      <div className="form-grid">
        <label className="full-field">Oppbevaringsråd<textarea rows={3} value={form.storageAdvice} onChange={(event) => update("storageAdvice", event.target.value)} maxLength={500} /></label>
        <div className="temperature-edit-group full-field">
          <b>Oppbevaringstemperatur</b>
          <div><label>Fra °C<input type="number" inputMode="decimal" step="0.5" min="-5" max="35" value={form.storageTemperatureMinC} onChange={(event) => update("storageTemperatureMinC", event.target.value)} /></label><label>Til °C<input type="number" inputMode="decimal" step="0.5" min="-5" max="35" value={form.storageTemperatureMaxC} onChange={(event) => update("storageTemperatureMaxC", event.target.value)} /></label></div>
        </div>
        <div className="temperature-edit-group full-field">
          <b>Serveringstemperatur</b>
          <div><label>Fra °C<input type="number" inputMode="decimal" step="0.5" min="-5" max="35" value={form.servingTemperatureMinC} onChange={(event) => update("servingTemperatureMinC", event.target.value)} /></label><label>Til °C<input type="number" inputMode="decimal" step="0.5" min="-5" max="35" value={form.servingTemperatureMaxC} onChange={(event) => update("servingTemperatureMaxC", event.target.value)} /></label></div>
        </div>
      </div>
    </fieldset>

    {(validationError || error) && <p className="form-error wine-edit-form__error" role="alert"><AlertTriangle aria-hidden="true" />{validationError || error}</p>}
    <div className="button-row wine-edit-form__actions"><button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Avbryt</button><button className="primary-button" disabled={busy || unchanged}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Lagre endringer</button></div>
  </form>;
}

function WineDetail({ wine, cellarId, tags, canEdit, action, refresh, consumption, onClose, onDrink, onRate }: { wine: Wine; cellarId: string; tags: Tag[]; canEdit: boolean; action: <T>(payload: Record<string, unknown>) => Promise<T>; refresh: (quiet?: boolean) => Promise<void>; consumption?: Consumption | null; onClose: () => void; onDrink: (wine: Wine) => void; onRate: (item: Consumption) => void }) {
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nameCopyStatus, setNameCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [purchase, setPurchase] = useState<PurchaseDetails>(defaultPurchaseDetails);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [showRemoveForm, setShowRemoveForm] = useState(false);
  const [removalReason, setRemovalReason] = useState<BottleRemovalReason>("other");
  const [removalBottleId, setRemovalBottleId] = useState("");
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [tagBottleId, setTagBottleId] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [tagBusyIds, setTagBusyIds] = useState<string[]>([]);
  const [tagPickerOrder, setTagPickerOrder] = useState<string[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const [tagStatusMessage, setTagStatusMessage] = useState("");
  const addFormRef = useRef<HTMLFormElement | null>(null);
  const removeFormRef = useRef<HTMLFormElement | null>(null);
  const tagPickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tagSearchInputRef = useRef<HTMLInputElement | null>(null);
  const tagPickerScrollPositionRef = useRef(0);
  const shouldRestoreTagPickerScrollRef = useRef(false);
  const nameCopyResetRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (nameCopyResetRef.current !== null) window.clearTimeout(nameCopyResetRef.current);
  }, []);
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
  useLayoutEffect(() => {
    if (showTagPicker || !shouldRestoreTagPickerScrollRef.current) return;
    shouldRestoreTagPickerScrollRef.current = false;
    const trigger = tagPickerTriggerRef.current;
    const detailModal = trigger?.closest<HTMLElement>(".wine-detail-modal");
    if (detailModal) detailModal.scrollTop = tagPickerScrollPositionRef.current;
    trigger?.focus({ preventScroll: true });
  }, [showTagPicker]);
  const copyWineName = async () => {
    if (nameCopyResetRef.current !== null) window.clearTimeout(nameCopyResetRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(wine.name);
      setNameCopyStatus("copied");
    } catch {
      setNameCopyStatus("error");
    }
    nameCopyResetRef.current = window.setTimeout(() => {
      setNameCopyStatus("idle");
      nameCopyResetRef.current = null;
    }, 1800);
  };
  const save = async (form: WineEditFormState) => {
    setBusy(true);
    setEditError(null);
    try {
      await action({ action: "updateWine", vintageId: wine.vintageId, ...form });
      await refresh(true);
      setEditing(false);
    } catch (caught) {
      setEditError(caught instanceof Error ? caught.message : "Vinopplysningene kunne ikke lagres.");
    } finally {
      setBusy(false);
    }
  };
  const saveOverviewImage = async (file: File) => {
    let uploadedImageId = "";
    try {
      const prepared = await prepareLabelImage(file);
      const blockingIssue = prepared.issues.find(blocksWineOverviewImage);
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
      throw caught;
    }
  };
  const replaceImage = async (file: File | undefined) => {
    if (!file || !cellarId || imageBusy) return;
    setImageBusy(true);
    setImageError(null);
    try {
      await saveOverviewImage(file);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Bildet kunne ikke lagres.");
    } finally {
      setImageBusy(false);
    }
  };
  const pasteImage = async () => {
    if (!cellarId || imageBusy) return;
    setImageBusy(true);
    setImageError(null);
    try {
      const file = await readClipboardImageFile();
      await saveOverviewImage(file);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Bildet kunne ikke limes inn.");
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
  const toggle = async (tag: Tag) => {
    const tagBottle = wine.availableBottles.find((bottle) => bottle.bottleId === tagBottleId);
    if (!tagBottle || tagBusyIds.includes(tag.id)) return;
    const wasAssigned = tagBottle.tagIds.includes(tag.id);
    setTagBusyIds((current) => [...current, tag.id]);
    setTagError(null);
    try {
      await action({ action: "toggleTag", bottleId: tagBottle.bottleId, tagId: tag.id });
      await refresh(true);
      setTagStatusMessage(`«${tag.name}» ${wasAssigned ? "fjernet" : "lagt til"}.`);
    } catch (caught) {
      setTagError(caught instanceof Error ? caught.message : `Kunne ikke ${wasAssigned ? "fjerne" : "legge til"} «${tag.name}».`);
    } finally {
      setTagBusyIds((current) => current.filter((id) => id !== tag.id));
    }
  };
  const createAndAssignTag = async () => {
    const nextName = tagQuery.trim();
    const tagBottle = wine.availableBottles.find((bottle) => bottle.bottleId === tagBottleId);
    if (!tagBottle || !nextName || tags.some((tag) => tagNamesMatch(tag.name, nextName))) return;
    setTagBusy(true);
    setTagError(null);
    try {
      const result = await action<{ tagId: string }>({ action: "assignTag", bottleId: tagBottle.bottleId, name: nextName });
      setTagPickerOrder((current) => [result.tagId, ...current.filter((id) => id !== result.tagId)]);
      setTagQuery("");
      await refresh(true);
      setTagStatusMessage(`«${nextName}» ble opprettet og lagt til.`);
      window.requestAnimationFrame(() => tagSearchInputRef.current?.focus());
    } catch (caught) {
      setTagError(caught instanceof Error ? caught.message : "Kunne ikke legge til merkelappen.");
    } finally { setTagBusy(false); }
  };
  const openTagPicker = (bottleId: string, trigger: HTMLButtonElement) => {
    tagPickerTriggerRef.current = trigger;
    const detailModal = trigger.closest<HTMLElement>(".wine-detail-modal");
    tagPickerScrollPositionRef.current = detailModal?.scrollTop ?? 0;
    shouldRestoreTagPickerScrollRef.current = true;
    const bottle = wine.availableBottles.find((candidate) => candidate.bottleId === bottleId);
    if (!bottle) return;
    setTagBottleId(bottleId);
    setTagPickerOrder(orderTagsForPicker(tags, bottle.tagIds).map((tag) => tag.id));
    setTagQuery("");
    setTagError(null);
    setShowTagPicker(true);
    window.requestAnimationFrame(() => tagSearchInputRef.current?.focus());
  };
  const closeTagPicker = () => {
    setShowTagPicker(false);
    setTagQuery("");
    setTagError(null);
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
    setRemovalBottleId(wine.availableBottles.length === 1 ? wine.availableBottles[0]?.bottleId ?? "" : "");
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
    if (!wine.availableCount || !wine.availableBottles.some((bottle) => bottle.bottleId === removalBottleId)) {
      setRemoveError(wine.availableCount ? "Velg hvilken flaske som skal fjernes." : "Det er ingen flasker å fjerne.");
      return;
    }
    setBusy(true);
    setRemoveError(null);
    try {
      await action({ action: "removeBottle", vintageId: wine.vintageId, bottleId: removalBottleId, reason: removalReason });
      await refresh(true);
      setShowRemoveForm(false);
    } catch (caught) {
      setRemoveError(caught instanceof Error ? caught.message : "Flasken kunne ikke fjernes.");
    } finally { setBusy(false); }
  };
  const removedCount = Math.max(0, wine.totalCount - wine.availableCount - wine.consumedCount);
  const publicBarcode = /^\d{8}$|^\d{12,14}$/.test(wine.barcode) ? wine.barcode : null;
  const publicSourceUrl = wine.sourceUrl && /^https?:\/\//i.test(wine.sourceUrl) ? wine.sourceUrl : null;
  const savedPublicSources = (wine.sources ?? []).filter((source) => /^https?:\/\//i.test(source.url));
  const detailSources: WineSource[] = savedPublicSources.length > 0
    ? savedPublicSources
    : publicSourceUrl
      ? [{
          sourceId: "legacy",
          url: publicSourceUrl,
          title: "Kilde til vinopplysningene",
          publisher: null,
          retrievedAt: null,
          sourceType: "legacy",
        }]
      : [];
  const hasTasteProfile = wine.foodPairings.length > 0 || wine.servingStyle !== "unknown" || wine.aromas.length > 0 || wine.flavors.length > 0 || Boolean(wine.tastingNote);
  const storageTemperature = temperatureRange(wine.storageTemperatureMinC, wine.storageTemperatureMaxC);
  const servingTemperature = temperatureRange(wine.servingTemperatureMinC, wine.servingTemperatureMaxC);
  const hasCareProfile = Boolean(wine.storageAdvice || storageTemperature || servingTemperature);
  const hasWineProfileData = hasTasteProfile || hasCareProfile;
  const productIsAiGenerated = PRODUCT_AI_SOURCES.has(wine.dataSource);
  const profileIsAiGenerated = wine.profileSource === "openai";
  const coreWasManuallyUpdated = hasAiManualUpdate(wine.productAiManualFields, CORE_PRODUCT_AI_FIELDS)
    || hasAiManualUpdate(wine.vintageAiManualFields, CORE_VINTAGE_AI_FIELDS);
  const profileWasManuallyUpdated = hasAiManualUpdate(wine.vintageAiManualFields, PROFILE_AI_FIELDS);
  const drinkWasManuallyUpdated = hasAiManualUpdate(wine.vintageAiManualFields, DRINK_AI_FIELDS);
  const drinkIsAiGenerated = profileIsAiGenerated && (wine.drinkSource === "external" || drinkWasManuallyUpdated);
  const hasWineProfile = hasWineProfileData || profileIsAiGenerated;
  const servingStyle = SERVING_STYLE_COPY[wine.servingStyle];
  const tagBottle = wine.availableBottles.find((bottle) => bottle.bottleId === tagBottleId) ?? null;
  const tagBottleIndex = tagBottle ? wine.availableBottles.findIndex((bottle) => bottle.bottleId === tagBottle.bottleId) : -1;
  const selectedBottleTagIds = tagBottle?.tagIds ?? [];
  const selectedTags = orderTagsForPicker(tags.filter((tag) => selectedBottleTagIds.includes(tag.id)), selectedBottleTagIds);
  const tagById = new Map(tags.map((tag) => [tag.id, tag]));
  const orderedFromSnapshot = tagPickerOrder.map((id) => tagById.get(id)).filter((tag): tag is Tag => Boolean(tag));
  const snapshotIds = new Set(orderedFromSnapshot.map((tag) => tag.id));
  const orderedPickerTags = [...orderedFromSnapshot, ...orderTagsForPicker(tags.filter((tag) => !snapshotIds.has(tag.id)), selectedBottleTagIds)];
  const normalizedTagSearch = normalizeTagQuery(tagQuery);
  const matchingPickerTags = orderedPickerTags.filter((tag) => !normalizedTagSearch || normalizeTagQuery(tag.name).includes(normalizedTagSearch));
  const exactTagMatch = normalizedTagSearch ? tags.find((tag) => tagNamesMatch(tag.name, tagQuery)) : undefined;
  const tagPickerHeadingId = `tag-picker-heading-${wine.vintageId}`;
  const tagPickerView = (
    <section className="tag-picker-view" id={`tag-picker-${wine.vintageId}`} aria-labelledby={tagPickerHeadingId}>
      <div className="tag-picker-view__intro">
        <span className="eyebrow">Organiser flasken</span>
        <h3 id={tagPickerHeadingId}>Velg merkelapper</h3>
        <p>{tagBottleIndex >= 0 ? `Du endrer bare flaske ${tagBottleIndex + 1}. ` : ""}Finn en merkelapp eller opprett en ny. Endringene lagres med én gang.</p>
      </div>
      <div className="tag-picker-view__controls">
        <label className="tag-picker-search" htmlFor={`tag-search-${wine.vintageId}`}><span>Søk eller opprett merkelapp</span><span className="search-field"><Search aria-hidden="true" /><input ref={tagSearchInputRef} id={`tag-search-${wine.vintageId}`} type="search" value={tagQuery} onChange={(event) => { setTagQuery(event.target.value); setTagError(null); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); if (tagQuery) setTagQuery(""); else closeTagPicker(); } }} placeholder="Skriv et navn …" maxLength={60} /></span></label>
        <div className="tag-picker-status" aria-live="polite"><span>{matchingPickerTags.length} treff</span><b>{selectedTags.length} valgt</b></div>
      </div>
      <div className="tag-picker-results">
        {matchingPickerTags.length ? <ul className="tag-picker-list" aria-label="Tilgjengelige merkelapper">
          {matchingPickerTags.map((tag) => {
            const selected = selectedBottleTagIds.includes(tag.id);
            const rowBusy = tagBusyIds.includes(tag.id);
            return <li key={tag.id}><button type="button" className={selected ? "selected" : ""} aria-pressed={selected} aria-busy={rowBusy} disabled={rowBusy || tagBusy} onClick={() => void toggle(tag)}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" /><span><b>{tag.name}</b><small>{tag.wineCount} {tag.wineCount === 1 ? "vin" : "viner"}</small></span><span className="tag-picker-check">{rowBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : selected ? <Check aria-hidden="true" /> : null}</span></button></li>;
          })}
        </ul> : <p className="tag-picker-empty">{tags.length ? `Ingen merkelapper matcher «${tagQuery.trim()}».` : "Ingen merkelapper ennå. Søk for å opprette den første."}</p>}
      </div>
      {normalizedTagSearch && !exactTagMatch && <button className="tag-picker-create" type="button" onClick={() => void createAndAssignTag()} disabled={tagBusy || !tagBottle}><Plus aria-hidden="true" /><span><b>Opprett «{tagQuery.trim()}»</b><small>og legg til på denne flasken</small></span>{tagBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}</button>}
      {tagError && <p className="form-error tag-picker-view__error" role="alert"><AlertTriangle aria-hidden="true" />{tagError}</p>}
      <div className="tag-picker-view__footer">
        <span><CircleCheck aria-hidden="true" /><span><b>{selectedTags.length} valgt</b><small>Lagres automatisk</small></span></span>
        <button className="primary-button tag-picker-done" type="button" onClick={closeTagPicker}>Ferdig</button>
      </div>
      <p className="sr-only" aria-live="polite">{tagStatusMessage}</p>
    </section>
  );
  return (
    <Modal title={showTagPicker ? `Merkelapper for flaske ${Math.max(1, tagBottleIndex + 1)}` : editing ? `Rediger ${wine.name}` : `${wine.name} ${wine.vintage}`} onClose={showTagPicker ? closeTagPicker : onClose} className={`wine-detail-modal${showTagPicker ? " wine-detail-modal--tag-picker" : ""}`} backAction={showTagPicker}>
      {showTagPicker ? tagPickerView : <>
      <div className="detail-hero">
        <WineArtwork wine={wine} size="large" />
        <div>
          <StatusPill wine={wine} />
          <span className="eyebrow">{wineTypeCopy[wine.wineType]} · {wine.vintage}</span>
          <div className="detail-name-row"><h3>{wine.name}</h3><button className={`icon-button detail-name-copy ${nameCopyStatus === "copied" ? "is-copied" : nameCopyStatus === "error" ? "is-error" : ""}`} type="button" onClick={() => void copyWineName()} aria-label={`Kopier navnet «${wine.name}»`} title={nameCopyStatus === "copied" ? "Kopiert" : nameCopyStatus === "error" ? "Kunne ikke kopiere – prøv igjen" : "Kopier navn"}>{nameCopyStatus === "copied" ? <Check aria-hidden="true" /> : nameCopyStatus === "error" ? <AlertTriangle aria-hidden="true" /> : <Copy aria-hidden="true" />}</button></div>
          <span className="sr-only" role="status" aria-live="polite">{nameCopyStatus === "copied" ? "Navnet er kopiert." : nameCopyStatus === "error" ? "Navnet kunne ikke kopieres. Prøv igjen." : ""}</span>
          <p>{wine.producer || "Produsent ikke oppgitt"}</p>
          {productIsAiGenerated && <AiOriginBadge manuallyUpdated={coreWasManuallyUpdated} className="detail-ai-badge" />}
          <div className="detail-count"><b>{wine.availableCount}</b><span>flasker på lager</span></div>
        </div>
      </div>
      {canEdit && <section className="detail-image-manager" aria-label="Bilde av vinen">
        <div><b>Bilde av vinen</b><small>JPEG, PNG eller WebP · maks 12 MB</small></div>
        <div className="detail-image-manager__actions">
          <label className={`secondary-button detail-image-upload ${imageBusy ? "disabled" : ""}`}>
            {imageBusy ? <LoaderCircle className="spin" /> : <Camera />} {wine.imageUrl ? "Bytt bilde" : "Legg til bilde"}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={imageBusy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void replaceImage(file); }} />
          </label>
          <button className="secondary-button" type="button" disabled={imageBusy} onClick={() => void pasteImage()} aria-label="Lim inn bilde av vinen fra utklippstavlen" title="Lim inn bilde fra utklippstavlen"><ClipboardPaste aria-hidden="true" /> Lim inn bilde</button>
          {wine.imageUrl && <button className="text-button" type="button" disabled={imageBusy} onClick={() => void removeImage()}><ImageOff /> Fjern bilde</button>}
        </div>
        {imageError && <p className="form-error" role="alert"><AlertTriangle />{imageError}</p>}
      </section>}
      {editing && canEdit ? <WineEditForm wine={wine} busy={busy} error={editError} onClearError={() => setEditError(null)} onCancel={() => { setEditError(null); setEditing(false); }} onSave={(nextForm) => void save(nextForm)} /> : <>
        <div className="detail-facts"><div><CalendarRange aria-hidden="true" /><span><small>Anbefalt periode</small><b>{drinkWindow(wine)}</b>{drinkIsAiGenerated && <AiOriginBadge manuallyUpdated={drinkWasManuallyUpdated} />}</span></div><div><MapPin aria-hidden="true" /><span><small>Opprinnelse</small><b>{[wine.region, wine.country].filter(Boolean).join(", ") || "Ikke oppgitt"}</b></span></div><div><Grape aria-hidden="true" /><span><small>Druer</small><b>{wine.grapes.join(", ") || "Ikke oppgitt"}</b></span></div></div>
        {consumption && <ConsumptionReview item={consumption} canEdit={canEdit} onRate={() => onRate(consumption)} />}
        {hasWineProfile && <section className="detail-section wine-profile-section" aria-labelledby="wine-profile-heading">
          <div className="section-heading"><div><span className="eyebrow">Smaksprofil og servering</span><h3 id="wine-profile-heading">Hva vinen passer til</h3></div>{profileIsAiGenerated && <AiOriginBadge manuallyUpdated={profileWasManuallyUpdated} />}</div>
          {!hasWineProfileData && <p className="wine-profile-empty">Profilopplysningene er fjernet manuelt. De kan legges inn igjen via Rediger.</p>}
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
          <button className="detail-more-toggle" type="button" aria-expanded={showMoreInfo} aria-controls="wine-more-info" onClick={() => setShowMoreInfo((current) => !current)}><span><Info aria-hidden="true" /><span><b>Mer info</b><small>Kjøp, datoer og registrerte opplysninger</small></span></span><ChevronDown className={showMoreInfo ? "open" : ""} aria-hidden="true" /></button>
          {showMoreInfo && <section className="detail-more-panel" id="wine-more-info" aria-label="Mer informasjon om vinen">
            <div className="detail-more-heading"><span className="eyebrow">Flaskene på lager</span><h3>Kjøp og registrering</h3></div>
            {wine.availableBottles?.length ? <div className="bottle-info-list">{wine.availableBottles.map((bottle, index) => <BottleInfoCard bottle={bottle} index={index} canEdit={canEdit} action={action} refresh={refresh} key={bottle.bottleId} />)}</div> : <p className="detail-more-empty">Ingen kjøpsopplysninger er registrert for flaskene på lager.</p>}
            <div className="detail-more-heading detail-more-heading--record"><span className="eyebrow">Om vinen</span><h3>Registrerte opplysninger</h3></div>
            <dl className="wine-record-list">
              {publicBarcode && <div><dt>Strekkode</dt><dd>{publicBarcode}</dd></div>}
              <div><dt>Registrert totalt</dt><dd>{wine.totalCount} {wine.totalCount === 1 ? "flaske" : "flasker"}</dd></div>
              <div><dt>Drukket</dt><dd>{wine.consumedCount} {wine.consumedCount === 1 ? "flaske" : "flasker"}</dd></div>
              {removedCount > 0 && <div><dt>Fjernet</dt><dd>{removedCount} {removedCount === 1 ? "flaske" : "flasker"}</dd></div>}
            </dl>
            {wine.drinkExplanation && <div className="drink-explanation"><b>Om den anbefalte perioden</b><p>{wine.drinkExplanation}</p></div>}
            {detailSources.length > 0 && <div className="detail-sources"><b>{detailSources.length === 1 ? "Kilde til vinopplysningene" : `${detailSources.length} kilder til vinopplysningene`}</b>{detailSources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={`${source.sourceId}-${source.url}`}><span><strong>{source.title}</strong>{source.publisher && source.publisher !== source.title && <small>{source.publisher}</small>}</span><ExternalLink aria-hidden="true" /></a>)}</div>}
          </section>}
        </div>
        <section className="detail-section tag-section">
          <div className="section-heading tag-section-heading"><div><span className="eyebrow">Organiser flaskene</span><h3>Merkelapper per flaske</h3></div></div>
          <p className="tag-section-intro">{canEdit ? "Hver flaske har egne merkelapper. Endringer på én flaske påvirker ikke de andre." : "Hver flaske kan ha egne merkelapper."}</p>
          {wine.availableBottles.length > 0 ? <div className="bottle-tag-list">{wine.availableBottles.map((bottle, index) => {
            const bottleTags = orderTagsForPicker(tags.filter((tag) => bottle.tagIds.includes(tag.id)), bottle.tagIds);
            const visibleTags = bottleTags.slice(0, 4);
            return <article className="bottle-tag-card" key={bottle.bottleId}>
              <div><b>Flaske {index + 1}</b><small>Kjøpt {displayDate(bottle.purchaseDate)}</small></div>
              <div className="tag-selection-chips" aria-label={`${bottleTags.length} valgte merkelapper for flaske ${index + 1}`}>
                {visibleTags.map((tag) => <span key={tag.id}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />{tag.name}</span>)}
                {bottleTags.length > visibleTags.length && <span className="tag-selection-more">+{bottleTags.length - visibleTags.length} flere</span>}
                {!bottleTags.length && <p>Ingen merkelapper valgt.</p>}
              </div>
              {canEdit && <button className="secondary-button tag-picker-trigger" type="button" aria-expanded={showTagPicker && tagBottleId === bottle.bottleId} aria-controls={`tag-picker-${wine.vintageId}`} onClick={(event) => openTagPicker(bottle.bottleId, event.currentTarget)}><Tags aria-hidden="true" /> {bottleTags.length ? "Endre" : "Legg til"}</button>}
            </article>;
          })}</div> : <p className="detail-more-empty">Det er ingen flasker på lager å merke.</p>}
        </section>
        {canEdit && showAddForm && <form className="detail-add-form" id="detail-add-panel" ref={addFormRef} role="region" aria-labelledby="detail-add-heading" onSubmit={add}>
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
        {canEdit && showRemoveForm && <form className="detail-remove-form" id="detail-remove-panel" ref={removeFormRef} role="region" aria-labelledby="detail-remove-heading" onSubmit={removeBottle}>
          <div className="detail-remove-form__heading"><span className="eyebrow">Fjern flaske</span><h3 id="detail-remove-heading" tabIndex={-1}>Fjern én fra beholdningen?</h3><p>Velg den konkrete flasken. Merkelapper på de andre flaskene påvirkes ikke.</p></div>
          <fieldset className="bottle-choice-list" disabled={busy}>
            <legend>Hvilken flaske skal fjernes?</legend>
            {wine.availableBottles.map((bottle, index) => {
              const selected = removalBottleId === bottle.bottleId;
              const bottleTags = tags.filter((tag) => bottle.tagIds.includes(tag.id));
              return <label className={`bottle-choice-card ${selected ? "selected" : ""}`} key={bottle.bottleId}>
                <input type="radio" name="removal-bottle" value={bottle.bottleId} checked={selected} onChange={() => { setRemovalBottleId(bottle.bottleId); setRemoveError(null); }} />
                <span className="bottle-choice-card__indicator" aria-hidden="true" />
                <span className="bottle-choice-card__copy"><b>Flaske {index + 1}</b><small>Kjøpt {displayDate(bottle.purchaseDate)} · {displayPrice(bottle.priceNokOre)}</small>{bottleTags.length > 0 && <span className="bottle-choice-card__tags">{bottleTags.map((tag) => <span key={tag.id}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />{tag.name}</span>)}</span>}</span>
              </label>;
            })}
          </fieldset>
          <fieldset className="remove-reason-picker">
            <legend>Hvorfor fjernes flasken?</legend>
            {([
              ["given_away", "Gitt bort"],
              ["broken", "Knust eller skadet"],
              ["other", "Annet"],
            ] as const).map(([value, label]) => <label key={value} className={removalReason === value ? "selected" : ""}><input type="radio" name="removal-reason" value={value} checked={removalReason === value} onChange={() => { setRemovalReason(value); setRemoveError(null); }} /><span>{label}</span></label>)}
          </fieldset>
          {removeError && <p className="form-error" role="alert"><AlertTriangle />{removeError}</p>}
          <div className="button-row"><button className="text-button" type="button" onClick={() => setShowRemoveForm(false)} disabled={busy}>Avbryt</button><button className="danger-button" disabled={busy || !removalBottleId}>{busy ? <LoaderCircle className="spin" /> : <Trash2 />} Fjern flaske</button></div>
        </form>}
        {canEdit && <div className="detail-actions"><button className="secondary-button" type="button" onClick={() => { setShowAddForm(false); setShowRemoveForm(false); setEditError(null); setEditing(true); }}><Pencil aria-hidden="true" /> Rediger</button><button className="secondary-button" type="button" aria-expanded={showAddForm} aria-controls="detail-add-panel" onClick={() => showAddForm ? setShowAddForm(false) : openAddForm()} disabled={busy}>{showAddForm ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />} {showAddForm ? "Lukk" : "Legg til"}</button><button className="secondary-button detail-remove-button" type="button" aria-expanded={showRemoveForm} aria-controls="detail-remove-panel" onClick={() => showRemoveForm ? setShowRemoveForm(false) : openRemoveForm()} disabled={busy || !wine.availableCount}>{showRemoveForm ? <X aria-hidden="true" /> : <Trash2 aria-hidden="true" />} {showRemoveForm ? "Lukk" : "Fjern"}</button><button className="primary-button" type="button" onClick={() => void onDrink(wine)} disabled={!wine.availableCount}><WineIcon aria-hidden="true" /> Drikk én</button></div>}
      </>}
      </>}
    </Modal>
  );
}

function ConsumptionReview({ item, canEdit, onRate }: { item: Consumption; canEdit: boolean; onRate: () => void }) {
  const headingId = `consumption-review-${item.id}`;
  return (
    <section className="detail-section consumption-review" aria-labelledby={headingId}>
      <div className="consumption-review__heading">
        <div><span className="eyebrow">Drukket {displayDate(item.consumedAt)}</span><h3 id={headingId}>Vurdering</h3><small>Registrert av {item.consumedBy}</small></div>
        {canEdit && <button className="secondary-button secondary-button--compact" type="button" onClick={onRate}><Pencil aria-hidden="true" /> {item.rating ? "Rediger" : "Legg til"}</button>}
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
