import { type ReactNode, useId } from 'react';
import type { PayPeriod } from '../../api/digestTypes';
import { optionsOf } from '../../utils/browse';
import {
  CURRENCIES,
  MAX_DURATION,
  MAX_EXPERIENCE,
  checkExperience,
  checkFirstMonth,
  checkLastMonth,
  checkLeastMonths,
  checkMostMonths,
  checkPay,
} from '../../utils/wantedNumbers';
import { CheckedField, FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { ChosenField } from '../ui/ChosenField';
import { MonthField } from '../ui/MonthField';
import { SelectMenu } from '../ui/SelectMenu';
import { Checkboxes } from './Checkboxes';
import { CONTRACT_LABELS, HOURS_LABELS, PAY_PERIOD_LABELS } from './digestMeta';
import type { WantedDraft } from './wantedDraft';
import type { WishPart } from './wishParts';
import { WordsField } from './WordsField';

const currencyNames = new Intl.DisplayNames('en', { type: 'currency' });
const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({
  value: code,
  label: code,
  detail: currencyNames.of(code),
})).sort((a, b) => a.label.localeCompare(b.label));

interface WishProps {
  part: WishPart;
  label: string;
  hint?: string;
  children: ReactNode;
}

/** One wish with its label, which can have several fields. */
export function Wish({ part, label, hint, children }: WishProps) {
  const hintId = useId();
  return (
    <fieldset
      data-part={part}
      aria-describedby={hint && hintId}
      className="min-w-0 scroll-mt-4 space-y-1.5"
    >
      <legend className={FIELD_LABEL_CLASS}>{label}</legend>
      {children}
      {hint && (
        <p
          id={hintId}
          className="cursor-text select-text text-[11px] leading-relaxed text-text-muted"
        >
          {hint}
        </p>
      )}
    </fieldset>
  );
}

interface MoreWishesProps {
  draft: WantedDraft;
  edit: (patch: Partial<WantedDraft> | ((now: WantedDraft) => Partial<WantedDraft>)) => void;
}

/** What only some people need: how a job is paid, when it starts, and what it asks for. */
export function MoreWishes({ draft, edit }: MoreWishesProps) {
  const { pay, starts, lasts } = draft;
  const hasAmount = pay.amount.trim() !== '';
  return (
    <div className="grid items-start gap-x-6 gap-y-5 md:grid-cols-2">
      <Wish part="contract" label="Contract" hint="Without a choice, all of them fit.">
        <div className="flex flex-wrap gap-2">
          <Checkboxes
            look="cards"
            options={optionsOf(CONTRACT_LABELS)}
            chosen={draft.contracts}
            onChange={(contracts) => edit({ contracts })}
          />
        </div>
      </Wish>
      <Wish part="hours" label="Working hours" hint="Without a choice, both fit.">
        <div className="flex flex-wrap gap-2">
          <Checkboxes
            look="cards"
            options={optionsOf(HOURS_LABELS)}
            chosen={draft.hours}
            onChange={(hours) => edit({ hours })}
          />
        </div>
      </Wish>
      <Wish
        part="pay"
        label="Lowest pay"
        hint="Before taxes, as most jobs say it. Without an amount, the pay does not matter."
      >
        <div className="grid items-start gap-2 sm:grid-cols-3">
          <CheckedField
            label="Amount"
            value={pay.amount}
            check={checkPay}
            inputMode="numeric"
            autoComplete="off"
            placeholder="1200"
            onChange={(amount) => edit((now) => ({ pay: { ...now.pay, amount } }))}
          />
          <ChosenField
            label="Currency"
            value={pay.currency}
            error={hasAmount && !pay.currency ? 'Choose the currency.' : undefined}
          >
            {({ id, describedBy, className }) => (
              <SelectMenu
                id={id}
                ariaLabel="Currency"
                ariaDescribedBy={describedBy}
                className={className}
                value={pay.currency}
                placeholder="Choose"
                searchLabel="Search currencies"
                options={CURRENCY_OPTIONS}
                onChange={(currency) => edit((now) => ({ pay: { ...now.pay, currency } }))}
              />
            )}
          </ChosenField>
          <ChosenField
            label="Period"
            value={pay.per}
            error={hasAmount && !pay.per ? 'Choose the period.' : undefined}
          >
            {({ id, describedBy, className }) => (
              <SelectMenu<PayPeriod | ''>
                id={id}
                ariaLabel="Period"
                ariaDescribedBy={describedBy}
                className={className}
                value={pay.per}
                placeholder="Choose"
                options={optionsOf(PAY_PERIOD_LABELS)}
                onChange={(per) => edit((now) => ({ pay: { ...now.pay, per } }))}
              />
            )}
          </ChosenField>
        </div>
      </Wish>
      <Wish part="start" label="Start" hint="One of the two months is enough.">
        <div className="grid items-start gap-2 sm:grid-cols-2">
          <MonthField
            label="First month"
            calendarLabel="Choose the first month"
            placeholder="2027-03"
            value={starts.first}
            check={checkFirstMonth}
            onChange={(first) => edit((now) => ({ starts: { ...now.starts, first } }))}
          />
          <MonthField
            label="Last month"
            calendarLabel="Choose the last month"
            placeholder="2027-09"
            value={starts.last}
            min={starts.first}
            check={checkLastMonth(starts.first)}
            onChange={(last) => edit((now) => ({ starts: { ...now.starts, last } }))}
          />
        </div>
      </Wish>
      <Wish
        part="duration"
        label="Length in months"
        hint={`Up to ${MAX_DURATION} months. One of the two is enough.`}
      >
        <div className="grid items-start gap-2 sm:grid-cols-2">
          <CheckedField
            label="At least"
            value={lasts.least}
            check={checkLeastMonths}
            inputMode="numeric"
            autoComplete="off"
            placeholder="4"
            onChange={(least) => edit((now) => ({ lasts: { ...now.lasts, least } }))}
          />
          <CheckedField
            label="At most"
            value={lasts.most}
            check={checkMostMonths(lasts.least)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="6"
            onChange={(most) => edit((now) => ({ lasts: { ...now.lasts, most } }))}
          />
        </div>
      </Wish>
      <Wish
        part="experience"
        label="Experience"
        hint={`From 0 to ${MAX_EXPERIENCE} years. A job that asks for more is left out.`}
      >
        <CheckedField
          label="Most years that a job asks for"
          value={draft.experience}
          check={checkExperience}
          inputMode="numeric"
          autoComplete="off"
          placeholder="2"
          onChange={(experience) => edit({ experience })}
        />
      </Wish>
      <div className="grid gap-2 md:col-span-2 md:grid-cols-2">
        <div data-part="language" className="scroll-mt-4">
          <Checkboxes
            look="cards"
            options={[
              {
                value: 'languages',
                label: 'Leave out jobs that ask for a language I do not speak well',
                detail: 'from your Career Database',
              },
            ]}
            chosen={draft.onlyMyLanguages ? ['languages'] : []}
            onChange={(chosen) => edit({ onlyMyLanguages: chosen.length > 0 })}
          />
        </div>
        <div data-part="permit" className="scroll-mt-4">
          <Checkboxes
            look="cards"
            options={[
              {
                value: 'permit',
                label: 'Leave out jobs that are only for citizens or sponsor no visa',
              },
            ]}
            chosen={draft.needsPermit ? ['permit'] : []}
            onChange={(chosen) => edit({ needsPermit: chosen.length > 0 })}
          />
        </div>
      </div>
      <div data-part="company" className="scroll-mt-4 md:col-span-2">
        <WordsField
          label="Companies never to show"
          value={draft.notAt}
          placeholder="Example Company"
          hint="Press Enter or a comma after each name."
          onChange={(change) => edit((now) => ({ notAt: change(now.notAt) }))}
        />
      </div>
    </div>
  );
}
