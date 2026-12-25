// Faults put into the page on purpose (scripts/ui-review.sh --plant), to see how many a reviewer finds. The reviewer is
// never told; the answer key goes beside the output folder, not into it. The first ones the measurements must catch, the last ones only an eye can.
export const PLANTED: { state: string; css: string; fault: string; by: 'measure' | 'eye' }[] = [
  { state: 'list', by: 'measure', fault: 'the subtitle is too dark', css: 'main h1 + p { color: #5c5c5c !important }' },
  { state: 'list', by: 'measure', fault: 'row names are 14px', css: '[role=option] .font-mono.text-xs { font-size: 14px !important }' },
  { state: 'panel', by: 'measure', fault: 'the panel title is bold', css: 'aside h2 { font-weight: 700 !important }' },
  { state: 'panel', by: 'measure', fault: 'the Remove button has 3px corners', css: 'aside > div:last-child button { border-radius: 3px !important }' },
  { state: 'list', by: 'eye', fault: 'heavy grey lines between rows', css: '[role=option] { box-shadow: 0 1px 0 #6b6b6b !important }' },
  { state: 'list', by: 'eye', fault: 'the Runs column heading is 9px off its figures', css: '[role=listbox] { } main .h-9 > span:nth-child(2) { transform: translateX(-9px) }' },
  { state: 'list', by: 'eye', fault: "the PreToolUse group's rows sit 5px further right", css: '[role=group][aria-labelledby="event-PreToolUse"] [role=option] { padding-left: 21px !important }' },
  { state: 'panel', by: 'eye', fault: 'error bars in the chart are green', css: 'aside [role=img] .bg-warn { background: #00bc7d !important }' },
  { state: 'panel', by: 'eye', fault: 'the gap between Event and Command is gone', css: 'aside dl { gap: 0 !important }' },
  { state: 'panel', by: 'eye', fault: 'the selected row looks like the others', css: '[role=option][aria-selected=true], [role=option][aria-selected=true]::before { background: transparent !important; box-shadow: none !important; border-color: transparent !important; outline: none !important }' },
]
