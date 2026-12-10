import {
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
} from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays } from "lucide-react";

const pad = (v: number): string => String(v).padStart(2, "0");

/**
 * Converts a datetime-local value to the active language's date order.
 */
const toDisplayValue = (
  datetimeLocalValue: string | undefined,
  language: string | undefined,
): string => {
  if (!datetimeLocalValue) return "";

  const date = new Date(datetimeLocalValue);
  if (Number.isNaN(date.getTime())) return datetimeLocalValue;

  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const datePart = language === "vi" ? `${day}/${month}` : `${month}/${day}`;
  return `${datePart}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/**
 * Parses a localized date and 24-hour time string to a datetime-local value (YYYY-MM-DDTHH:mm).
 * In strict mode, also verifies round-trip local Date fields so impossible calendar dates
 * (e.g. Feb 31) and nonexistent local DST spring-forward gaps are rejected.
 */
const parseDisplayDateTimeValue = (
  displayStr: string,
  language: string | undefined,
  strict = false,
): string | null => {
  if (!displayStr) return null;

  const match = displayStr
    .trim()
    .match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})\s+(\d{1,2}):(\d{2})$/);

  if (!match) return null;

  const [, first, second, yearStr, hourStr, minuteStr] = match;
  const [dayStr, monthStr] =
    language === "vi" ? [first, second] : [second, first];
  const day = Number(dayStr);
  const month = Number(monthStr);
  const year = Number(yearStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }

  if (strict) {
    const candidate = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (
      Number.isNaN(candidate.getTime()) ||
      candidate.getFullYear() !== year ||
      candidate.getMonth() !== month - 1 ||
      candidate.getDate() !== day ||
      candidate.getHours() !== hour ||
      candidate.getMinutes() !== minute
    ) {
      return null;
    }
  }

  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
};

export interface DateTimeInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange"
> {
  value?: string;
  onChange?: (value: string) => void;
  validationMode?: "legacy" | "strict";
  onValidityChange?: (valid: boolean) => void;
  dateOrder?: "locale" | "day-first";
  pickerLabel?: string;
}

/**
 * A date-time input with locale date order and a stable format while editing.
 *
 * Props:
 * - value: datetime-local string (YYYY-MM-DDTHH:mm)
 * - onChange: called with datetime-local string when valid input is provided
 * - validationMode: "legacy" (default) or "strict" (round-trip calendar/DST check & retain invalid text on blur)
 * - onValidityChange: notified when strict validity changes
 * - dateOrder: optionally fixes day-first formatting regardless of the UI language
 * - pickerLabel: accessible label that enables the native calendar button
 * - All other input props are forwarded to the underlying <input>.
 */
const DateTimeInput = ({
  value = "",
  onChange,
  className = "",
  validationMode = "legacy",
  onValidityChange,
  dateOrder = "locale",
  pickerLabel,
  ...rest
}: DateTimeInputProps) => {
  const { i18n } = useTranslation("common");
  const language = dateOrder === "day-first" ? "vi" : i18n.resolvedLanguage;
  const pickerRef = useRef<HTMLInputElement>(null);
  const isStrict = validationMode === "strict";
  const [editingLanguage, setEditingLanguage] = useState(language);
  const [draftText, setDraftText] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [syncedValue, setSyncedValue] = useState(value);

  if (syncedValue !== value) {
    setSyncedValue(value);
    if (!isEditing) {
      setDraftText("");
      setHasError(false);
    }
  }

  const externalDisplayText = toDisplayValue(value, language);
  const displayText =
    isEditing || (isStrict && hasError) ? draftText : externalDisplayText;

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraftText(raw);

    const parsed = parseDisplayDateTimeValue(
      raw,
      isEditing ? editingLanguage : language,
      isStrict,
    );
    if (parsed) {
      setHasError(false);
      onValidityChange?.(true);
      onChange?.(parsed);
    } else if (raw === "") {
      setHasError(false);
      onValidityChange?.(true);
      onChange?.("");
    } else {
      setHasError(true);
      onValidityChange?.(false);
    }
  };

  const handleFocus = () => {
    if (!(isStrict && hasError)) {
      setEditingLanguage(language);
      setDraftText(displayText);
    }
    setIsEditing(true);
  };

  const handleBlur = () => {
    if (isStrict && hasError) {
      setIsEditing(false);
      onValidityChange?.(false);
      return;
    }
    setDraftText("");
    setHasError(false);
    setIsEditing(false);
  };

  const textInput = (
    <input
      type="text"
      inputMode="numeric"
      value={displayText}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      aria-invalid={hasError || undefined}
      placeholder={
        dateOrder === "day-first"
          ? "dd/mm/yyyy HH:mm"
          : (isEditing ? editingLanguage : language) === "vi"
            ? "dd/mm/YYYY HH:mm"
            : "mm/dd/YYYY HH:mm"
      }
      className={`${className}${pickerLabel ? " w-full min-w-0 pr-[44px]" : ""}${hasError ? " ring-2 ring-[var(--color-danger)] ring-offset-1" : ""}`}
      {...rest}
    />
  );

  if (!pickerLabel) return textInput;

  return (
    <div className="relative min-w-0">
      {textInput}
      <input
        ref={pickerRef}
        type="datetime-local"
        className="invisible absolute bottom-0 left-0 h-0 w-0"
        tabIndex={-1}
        aria-hidden="true"
        disabled={rest.disabled || rest.readOnly}
        value={value}
        onChange={(event) => {
          setDraftText("");
          setHasError(false);
          setIsEditing(false);
          onValidityChange?.(true);
          onChange?.(event.target.value);
        }}
      />
      <button
        type="button"
        aria-label={pickerLabel}
        disabled={rest.disabled || rest.readOnly}
        className="absolute right-0 top-0 flex h-full min-h-[44px] w-[44px] items-center justify-center rounded-[12px] text-inherit hover:text-[var(--v2-accent)] focus-visible:outline-2 focus-visible:outline-[var(--v2-accent)] disabled:opacity-50"
        onClick={() => pickerRef.current?.showPicker()}
      >
        <CalendarDays size={18} aria-hidden="true" />
      </button>
    </div>
  );
};

export default DateTimeInput;
