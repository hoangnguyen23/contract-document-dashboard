/** Class strings shared by buttons, links that look like buttons, and segmented tabs. */

/** Shared look of a button, also used by links that act as buttons. */
export const buttonBase = 'inline-flex items-center justify-center whitespace-nowrap font-medium rounded-lg transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-y-0 select-none [&_svg]:shrink-0';

export const buttonVariants = {
  primary: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-[0_1px_2px_rgb(16_24_40/0.12),inset_0_1px_0_rgb(255_255_255/0.12)] focus-visible:ring-indigo-500 border border-indigo-700/60 dark:border-indigo-500/60 dark:bg-indigo-500 dark:hover:bg-indigo-400',
  secondary: 'bg-slate-900 hover:bg-slate-800 text-white shadow-sm focus-visible:ring-slate-500 border border-slate-900 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:border-white',
  outline: 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 hover:border-slate-400/70 dark:hover:bg-slate-800 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200 shadow-[0_1px_2px_rgb(16_24_40/0.05)] focus-visible:ring-indigo-500',
  ghost: 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white focus-visible:ring-indigo-500 border border-transparent',
  danger: 'bg-rose-600 hover:bg-rose-700 text-white shadow-[0_1px_2px_rgb(16_24_40/0.12),inset_0_1px_0_rgb(255_255_255/0.12)] focus-visible:ring-rose-500 border border-rose-700/60',
};

export const buttonSizes = {
  sm: 'text-xs h-8 px-3 gap-1.5 [&_svg]:w-3.5 [&_svg]:h-3.5',
  md: 'text-sm h-9 px-3.5 gap-2',
  lg: 'text-[15px] h-11 px-5 gap-2.5',
};

/** A row of filter tabs drawn as one segmented control; the chosen one is a raised white chip. */
export const segmentListClass = 'inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/70 p-0.5 ring-1 ring-inset ring-slate-200/70 dark:ring-slate-700/50';
export const segmentClass = (active: boolean) =>
  'px-3 py-1.5 rounded-md text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ' +
  (active
    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgb(16_24_40/0.08)] ring-1 ring-slate-900/5 dark:bg-slate-700 dark:text-white dark:ring-white/5'
    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white');
