import React from 'react';
import { cn } from './Button';
import { controlClass, controlError, controlOk, errorClass, labelClass } from './fieldStyles';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, icon, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label htmlFor={inputId} className={labelClass}>
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 [&_svg]:w-4 [&_svg]:h-4">
              {icon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            className={cn(
              controlClass,
              icon ? 'pl-9 pr-3 py-2' : 'px-3 py-2',
              error ? controlError : controlOk,
              className
            )}
            {...props}
            aria-invalid={error ? true : props['aria-invalid']}
            aria-describedby={[props['aria-describedby'], error && inputId + '-error'].filter(Boolean).join(' ') || undefined}
          />
        </div>
        {error && <p id={inputId + '-error'} className={errorClass}>{error}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';
