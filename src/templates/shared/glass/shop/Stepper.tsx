import { IconMinus, IconPlus } from "../icons";

/** Minus, number, plus. */
export default function Stepper({ label, value, onLess, onMore, lessDisabled = false, moreDisabled = false }: {
  label: string;
  value: number;
  onLess: () => void;
  onMore: () => void;
  lessDisabled?: boolean;
  moreDisabled?: boolean;
}) {
  return (
    <div className="gx-step" role="group" aria-label={label}>
      <button type="button" aria-label="One less" onClick={onLess} disabled={lessDisabled}>
        <IconMinus size={16} />
      </button>
      <span aria-live="polite" aria-atomic="true">
        {value}
      </span>
      <button type="button" aria-label="One more" onClick={onMore} disabled={moreDisabled}>
        <IconPlus size={16} />
      </button>
    </div>
  );
}
