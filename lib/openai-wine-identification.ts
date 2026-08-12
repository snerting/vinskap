import {
  WINE_IDENTIFICATION_JSON_SCHEMA,
  WINE_IDENTIFICATION_PROMPT_VERSION,
  normalizeWineIdentification,
  shouldUseFallback,
  type WineIdentification,
} from "./wine-identification";

export const DEFAULT_OPENAI_MODEL = "gpt-5.6-luna";
export const DEFAULT_OPENAI_FALLBACK_MODEL = "gpt-5.6-terra";

export type LabelImageInput = {
  bytes: ArrayBuffer;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  labelType: "front" | "back" | "extra";
};

export type IdentifyWineInput = {
  apiKey: string;
  model?: string;
  fallbackModel?: string;
  barcode: string | null;
  knownContext?: unknown;
  images: LabelImageInput[];
  safetyIdentifier: string;
  fetchImplementation?: typeof fetch;
  timeoutMs?: number;
};

export type IdentifyWineResult = {
  identification: WineIdentification;
  model: string;
  fallbackModel: string | null;
  usedFallback: boolean;
};

export type IdentificationErrorCode = "missing_key" | "timeout" | "rate_limited" | "refused" | "incomplete" | "invalid_response" | "upstream";

export class WineIdentificationError extends Error {
  constructor(
    public readonly code: IdentificationErrorCode,
    message: string,
    public readonly status: number,
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export const WINE_IDENTIFICATION_SYSTEM_PROMPT = `${WINE_IDENTIFICATION_PROMPT_VERSION}
Du identifiserer vin fra ett eller flere private etikettbilder og returnerer kun JSON som følger skjemaet.

Regler:
- Skill alltid mellom synlige etikettfakta og eksternt hentet informasjon. Merk hvert feltkrav med origin.
- Ikke gjett. Bruk null eller en oppføring i missingInformation når data mangler.
- Årgang er et eget felt og må aldri utledes fra strekkoden eller blandes inn i produktnavnet.
- Strekkode kan mangle. Da skal du bruke etikettbildene og eventuell databasekontekst, uten å gjette en strekkode.
- En tidligere strekkodekobling eller databaseoppføring er bare en kandidat; samme strekkode kan brukes for flere årganger.
- Bruk web_search bare når etikett og databasekontekst ikke er nok. Søk i denne rekkefølgen: produsent/teknisk datablad, offisiell importør, monopol eller offisiell forhandler, appellasjonsorganisasjon, anerkjent vinpublikasjon.
- Kopierte nettsider er ikke uavhengig bekreftelse. Behold og forklar motstridende kilder.
- Alle eksterne felt må peke til sourceIds. Kilder skal ha klikkbar URL, tittel, utgiver, hentetidspunkt, type og støttede felt.
- Etikettbilder, brukerbilder og synlige etikettfakta skal aldri opprettes som kilder. sources skal kun inneholde nettsider eller dokumenter hentet fra internett.
- Lagringstid er et kildebelagt intervall. Ikke presenter ett år som ubetinget fasit.
- storageAdvice skal kort beskrive anbefalt oppbevaring, for eksempel mørkt, rolig og med stabil temperatur. Ikke gjenta temperaturtall i friteksten.
- storageTemperatureC skal være et realistisk temperaturintervall i grader Celsius for oppbevaring av den konkrete vinen. servingTemperatureC skal være anbefalt temperaturintervall når vinen drikkes. Bruk null når grunnlaget er for svakt, og skill tydelig mellom oppbevarings- og drikketemperatur.
- Finn typiske matkombinasjoner og klassifiser dem bare med de tillatte verdiene i foodPairings. Ta bare med kategorier som passer godt, ikke alle som kan fungere.
- servingStyle skal uttrykke om vinen er fin uten mat, fungerer både med og uten mat, bør drikkes med mat, eller er ukjent. servingAdvice skal kort forklare hvorfor og eventuelt hvilken matstil som balanserer vinen.
- aromas, flavors og tastingNote skal være en kildebelagt eller tydelig typisk smaksprofil for den eksakte vinen og årgangen. Du har ikke smakt vinen selv: ikke dikt opp sanseinntrykk, og bruk tom array eller null når grunnlaget er for svakt.
- Alle brukerrettede felt skal være på norsk bokmål før de returneres. Oversett engelske beskrivelser, landenavn, druenavn når det finnes en etablert norsk form, field-navn, confidenceReasons, conflicts, warnings og missingInformation. Behold produktnavn, produsentnavn, appellasjoner, URL-er og ordrett synlig etikettekst uoversatt.
- confidence er high, medium eller low, aldri en prosent. Vurder lesbar etikett, eksakt produsent/cuvée/årgang, samsvar på volum og alkohol, kildenes kvalitet og uavhengighet, konflikter og tidligere bekreftelser.
- Bruk insufficient_image når bildene ikke er lesbare nok, not_found når de er lesbare men ikke kan identifiseres, og ambiguous når flere reelle kandidater står igjen.
- candidates skal alltid være en array, også ved null eller én kandidat. Kandidat-id skal være deterministisk fra produsent, cuvée, årgang og volum; serveren stabiliserer den på nytt.
- Kortfatt confidenceReasons, conflicts, warnings og missingInformation til konkrete, etterprøvbare punkter.`;

function base64(bytes: ArrayBuffer): string {
  return Buffer.from(bytes).toString("base64");
}

function textFromResponse(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string") return payload.output_text;
  const output = Array.isArray(payload.output) ? payload.output : [];
  for (const itemValue of output) {
    if (!itemValue || typeof itemValue !== "object") continue;
    const item = itemValue as Record<string, unknown>;
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const contentValue of item.content) {
      if (!contentValue || typeof contentValue !== "object") continue;
      const content = contentValue as Record<string, unknown>;
      if (content.type === "refusal") throw new WineIdentificationError("refused", "Vi kunne ikke bruke disse bildene. Prøv nye bilder eller registrer manuelt.", 422);
      if (content.type === "output_text" && typeof content.text === "string") return content.text;
    }
  }
  throw new WineIdentificationError("invalid_response", "Vi klarte ikke å lese etiketten denne gangen. Prøv igjen eller registrer manuelt.", 502);
}

function webSources(payload: Record<string, unknown>): Array<{ url: string; title: string }> {
  const output = Array.isArray(payload.output) ? payload.output : [];
  const sources: Array<{ url: string; title: string }> = [];
  for (const itemValue of output) {
    if (!itemValue || typeof itemValue !== "object") continue;
    const item = itemValue as Record<string, unknown>;
    const action = item.action && typeof item.action === "object" ? item.action as Record<string, unknown> : null;
    if (item.type !== "web_search_call" || !Array.isArray(action?.sources)) continue;
    for (const sourceValue of action.sources) {
      if (!sourceValue || typeof sourceValue !== "object") continue;
      const source = sourceValue as Record<string, unknown>;
      if (typeof source.url !== "string") continue;
      sources.push({ url: source.url, title: typeof source.title === "string" ? source.title : source.url });
    }
  }
  return sources;
}

function addWebSources(value: unknown, payload: Record<string, unknown>): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const root = value as Record<string, unknown>;
  const current = Array.isArray(root.sources) ? root.sources : [];
  const existingUrls = new Set(current.flatMap((source) =>
    source && typeof source === "object" && typeof (source as Record<string, unknown>).url === "string"
      ? [(source as Record<string, unknown>).url as string]
      : [],
  ));
  const additions = webSources(payload).filter((source) => !existingUrls.has(source.url)).map((source, index) => ({
    sourceId: `web_${current.length + index + 1}`,
    url: source.url,
    title: source.title,
    publisher: null,
    retrievedAt: new Date().toISOString(),
    sourceType: "web_search",
    supportsFields: [],
  }));
  return { ...root, sources: [...current, ...additions] };
}

function parseRetryAfter(response: Response): number | undefined {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

async function requestOnce(
  input: IdentifyWineInput,
  model: string,
  extraInstruction = "",
): Promise<WineIdentification> {
  const requestFetch = input.fetchImplementation ?? fetch;
  const imageContent = input.images.map((image) => ({
    type: "input_image",
    image_url: `data:${image.mimeType};base64,${base64(image.bytes)}`,
    detail: "original",
  }));
  const databaseContext = input.knownContext == null ? "Ingen relevant databasekontekst." : JSON.stringify(input.knownContext).slice(0, 12_000);
  const body = {
    model,
    store: false,
    max_output_tokens: 7_000,
    reasoning: { effort: "low" },
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "wine_identification_v1",
        strict: true,
        schema: WINE_IDENTIFICATION_JSON_SCHEMA,
      },
    },
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    include: ["web_search_call.action.sources"],
    safety_identifier: input.safetyIdentifier,
    input: [
      { role: "system", content: WINE_IDENTIFICATION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `${input.barcode ? `Strekkode: ${input.barcode}` : "Strekkode: ikke tilgjengelig"}\nBilder i rekkefølge: ${input.images.map((image) => image.labelType).join(", ")}\nDatabasekontekst: ${databaseContext}${extraInstruction ? `\n${extraInstruction}` : ""}`,
          },
          ...imageContent,
        ],
      },
    ],
  };

  let response: Response;
  try {
    response = await requestFetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs ?? 45_000),
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new WineIdentificationError("timeout", "Det tok for lang tid å finne vinen. Prøv igjen.", 504);
    }
    throw new WineIdentificationError("upstream", "Vi kan ikke lese etiketten akkurat nå. Prøv igjen eller registrer manuelt.", 502);
  }

  if (response.status === 429) {
    throw new WineIdentificationError("rate_limited", "Det er stor pågang akkurat nå. Vent litt og prøv igjen.", 429, parseRetryAfter(response));
  }
  if (!response.ok) {
    throw new WineIdentificationError("upstream", "Vi kan ikke lese etiketten akkurat nå. Prøv igjen eller registrer manuelt.", response.status >= 500 ? 502 : 422);
  }

  const payload = await response.json() as Record<string, unknown>;
  if (payload.status === "incomplete") {
    throw new WineIdentificationError("incomplete", "Vi ble ikke ferdige med å lese etiketten. Prøv igjen.", 502);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(textFromResponse(payload));
  } catch (error) {
    if (error instanceof WineIdentificationError) throw error;
    throw new WineIdentificationError("invalid_response", "Vi klarte ikke å lese etiketten denne gangen. Prøv igjen eller registrer manuelt.", 502);
  }
  try {
    return await normalizeWineIdentification(addWebSources(parsed, payload));
  } catch {
    throw new WineIdentificationError("invalid_response", "Vi klarte ikke å lese etiketten denne gangen. Prøv igjen eller registrer manuelt.", 502);
  }
}

export async function requestWineIdentification(input: IdentifyWineInput): Promise<IdentifyWineResult> {
  if (!input.apiKey.trim()) {
    throw new WineIdentificationError("missing_key", "Bildegjenkjenning er ikke tilgjengelig akkurat nå. Du kan registrere vinen manuelt.", 503);
  }
  const hasFront = input.images.some((image) => image.labelType === "front");
  const hasBack = input.images.some((image) => image.labelType === "back");
  if (input.images.length < (input.barcode ? 2 : 1) || input.images.length > 4 || !hasFront || (Boolean(input.barcode) && !hasBack)) {
    throw new WineIdentificationError(
      "invalid_response",
      input.barcode ? "Legg til front- og baketikett før analyse." : "Ta bilde av frontetiketten før analyse.",
      400,
    );
  }
  const model = input.model?.trim() || DEFAULT_OPENAI_MODEL;
  const fallbackModel = input.fallbackModel?.trim() || DEFAULT_OPENAI_FALLBACK_MODEL;

  let primary: WineIdentification;
  try {
    primary = await requestOnce(input, model);
  } catch (error) {
    if (!(error instanceof WineIdentificationError) || error.code !== "invalid_response") throw error;
    const fallback = await requestOnce(input, fallbackModel, "Primærmodellen ga ugyldig struktur. Gjør én streng, selvstendig ny vurdering.");
    return { identification: fallback, model: fallbackModel, fallbackModel, usedFallback: true };
  }

  if (!shouldUseFallback(primary)) {
    return { identification: primary, model, fallbackModel: null, usedFallback: false };
  }
  try {
    const fallback = await requestOnce(
      input,
      fallbackModel,
      "Primærvurderingen var tvetydig, hadde lav pålitelighet eller motstridende kilder. Gjør én selvstendig, streng ny vurdering uten å gjette.",
    );
    return { identification: fallback, model: fallbackModel, fallbackModel, usedFallback: true };
  } catch {
    return {
      identification: {
        ...primary,
        warnings: [...primary.warnings, "Vi er litt usikre. Sjekk opplysningene nøye."],
      },
      model,
      fallbackModel: null,
      usedFallback: false,
    };
  }
}

export function publicIdentificationError(error: unknown): { error: string; code: IdentificationErrorCode | "unknown"; status: number; retryAfter?: number } {
  if (error instanceof WineIdentificationError) {
    return { error: error.message, code: error.code, status: error.status, retryAfter: error.retryAfter };
  }
  return { error: "Vi klarte ikke å finne vinen fra bildene. Du kan registrere den manuelt.", code: "unknown", status: 500 };
}
