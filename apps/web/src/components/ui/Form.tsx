import React from 'react';
import { cn } from './Button';

const control = 'block w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/80 focus:border-indigo-500 disabled:opacity-50';
const labelClass = 'block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export const Select: React.FC<SelectProps> = ({ label, error, className, id, children, ...props }) => {
  const generated = React.useId();
  const selectId = id ?? generated;
  return (
    <div className="w-full space-y-1.5">
      {label && <label htmlFor={selectId} className={labelClass}>{label}</label>}
      <select id={selectId} className={cn(control, error && 'border-rose-400', className)} {...props}>{children}</select>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}
    </div>
  );
};

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea: React.FC<TextareaProps> = ({ label, error, className, id, ...props }) => {
  const generated = React.useId();
  const areaId = id ?? generated;
  return (
    <div className="w-full space-y-1.5">
      {label && <label htmlFor={areaId} className={labelClass}>{label}</label>}
      <textarea id={areaId} rows={3} className={cn(control, error && 'border-rose-400', className)} {...props} />
      {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}
    </div>
  );
};

export const Checkbox: React.FC<{ label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }> = ({ label, checked, onChange, hint }) => (
  <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
    <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>
      {label}
      {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </span>
  </label>
);

/** Server validation errors carry the field name as a JSON pointer, e.g. "/taxCode". */
export function fieldErrors(error: unknown): Record<string, string> {
  const violations = (error as { violations?: { path: string; message: string }[] })?.violations ?? [];
  return Object.fromEntries(violations.map((v) => [v.path.replace(/^\//, ''), v.message]));
}
