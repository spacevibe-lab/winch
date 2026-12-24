import { cn } from 'cn'

// One choice of a few, side by side in one frame. Buttons and not radios: an arrow key would choose, and a choice can write.
function Segmented<T extends string>({ label, options, value, disabled = false, onChange, className }: {
  label: string
  options: { value: T; label: string }[]
  value: T | null
  disabled?: boolean
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div data-slot="segmented" role="group" aria-label={label} className={cn('flex gap-0.5 rounded-lg border border-input p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          className="h-7 flex-1 rounded-md font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none aria-pressed:bg-tile aria-pressed:text-foreground"
          onClick={() => option.value !== value && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export { Segmented }
