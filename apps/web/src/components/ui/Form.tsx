import React from 'react';
import { cn } from './Button';
import { controlClass, controlError, controlOk, errorClass, labelClass } from './fieldStyles';

const control = controlClass + ' px-3 py-2';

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
      <select id={selectId} className={cn(control, error ? controlError : controlOk, className)} {...props}>{children}</select>
      {error && <p className={errorClass}>{error}</p>}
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
      <textarea id={areaId} rows={3} className={cn(control, error ? controlError : controlOk, className)} {...props} />
      {error && <p className={errorClass}>{error}</p>}
    </div>
  );
};

export const Checkbox: React.FC<{ label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }> = ({ label, checked, onChange, hint }) => (
  <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
    <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-indigo-600 text-indigo-600 focus:ring-indigo-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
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
