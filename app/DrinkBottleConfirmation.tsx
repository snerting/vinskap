"use client";

import { AlertTriangle, LoaderCircle, Trash2, Wine as WineIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

export type AvailableBottle = {
  bottleId: string;
  purchaseDate: string;
  priceNokOre: number;
  addedAt: string;
  addedBy: string;
  tagIds: string[];
};

type BottleTag = { id: string; name: string; color: string };

type Props = {
  bottles: AvailableBottle[];
  tags?: BottleTag[];
  mode?: "drink" | "remove";
  busy: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (bottleId: string) => void | Promise<void>;
};

function displayDate(value: string): string {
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

export default function DrinkBottleConfirmation({ bottles, tags = [], mode = "drink", busy, error, onCancel, onConfirm }: Props) {
  const groupId = useId();
  const [chosenBottleId, setChosenBottleId] = useState("");
  const selectedBottleId = bottles.length === 1
    ? bottles[0]?.bottleId ?? ""
    : bottles.some((bottle) => bottle.bottleId === chosenBottleId) ? chosenBottleId : "";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedBottleId || busy) return;
    void onConfirm(selectedBottleId);
  };

  return (
    <form className="drink-confirmation" onSubmit={submit}>
      <header className="drink-confirmation__intro">
        <span className="eyebrow">{mode === "drink" ? "Bekreft drikking" : "Velg flaske"}</span>
        <h3>{mode === "drink" ? "Hvilken flaske drikker du?" : "Hvilken flaske vil du fjerne?"}</h3>
        <p>Ingenting registreres før du bekrefter valget.</p>
      </header>

      {bottles.length > 0 ? (
        <fieldset className="bottle-choice-list" disabled={busy}>
          <legend>{bottles.length === 1 ? "Flasken som registreres" : "Velg én flaske"}</legend>
          {bottles.map((bottle, index) => {
            const selected = selectedBottleId === bottle.bottleId;
            const inputId = `${groupId}-bottle-${index}`;
            const bottleTags = tags.filter((tag) => bottle.tagIds.includes(tag.id));
            return (
              <label
                className={`bottle-choice-card ${selected ? "selected" : ""}`}
                htmlFor={inputId}
                aria-label={`Velg flaske ${index + 1}, kjøpt ${displayDate(bottle.purchaseDate)}${bottleTags.length ? `, merkelapper ${bottleTags.map((tag) => tag.name).join(", ")}` : ""}`}
                key={bottle.bottleId}
              >
                <input
                  id={inputId}
                  type="radio"
                  name={`${mode}-bottle-${groupId}`}
                  value={bottle.bottleId}
                  checked={selected}
                  onChange={() => setChosenBottleId(bottle.bottleId)}
                />
                <span className="bottle-choice-card__indicator" aria-hidden="true" />
                <span className="bottle-choice-card__copy">
                  <b>Flaske {index + 1}</b>
                  <small>Kjøpt {displayDate(bottle.purchaseDate)} · {displayPrice(bottle.priceNokOre)}</small>
                  <small>Lagt til {displayDate(bottle.addedAt)} av {bottle.addedBy}</small>
                  {bottleTags.length > 0 && <span className="bottle-choice-card__tags" aria-label="Merkelapper">{bottleTags.map((tag) => <span key={tag.id}><span className={`tag-dot tag-dot--${tag.color}`} aria-hidden="true" />{tag.name}</span>)}</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" /> Det er ingen tilgjengelige flasker å registrere.</p>
      )}

      <p className="drink-confirmation__note">{mode === "drink" ? "Valget kan angres fra meldingen som vises etterpå." : "Bare den valgte flasken fjernes fra beholdningen."}</p>
      {error && <p className="form-error" role="alert"><AlertTriangle aria-hidden="true" /> {error}</p>}

      <div className="button-row drink-confirmation__actions">
        <button className="text-button" type="button" disabled={busy} onClick={onCancel}>Avbryt</button>
        <button className={mode === "drink" ? "primary-button" : "danger-button"} type="submit" disabled={busy || !selectedBottleId || bottles.length === 0}>
          {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : mode === "drink" ? <WineIcon aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
          {busy ? "Registrerer …" : mode === "drink" ? "Bekreft drukket" : "Velg denne flasken"}
        </button>
      </div>
    </form>
  );
}
