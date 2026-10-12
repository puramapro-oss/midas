'use client'

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useId,
  type ReactNode,
} from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils/formatters'

export interface SelectOption {
  value: string
  label: string
  icon?: ReactNode
  disabled?: boolean
}

export interface SelectProps {
  options: SelectOption[]
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  label?: string
  error?: string
  disabled?: boolean
  className?: string
}

export function Select({
  options,
  value,
  onChange,
  placeholder = 'Sélectionner...',
  label,
  error,
  disabled = false,
  className,
}: SelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef({ text: '', time: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  const selected = options.find((o) => o.value === value)

  const handleSelect = (option: SelectOption) => {
    if (!option || option.disabled || disabled) return
    onChange?.(option.value)
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  const handleClickOutside = useCallback((e: MouseEvent) => {
    if (
      containerRef.current &&
      !containerRef.current.contains(e.target as Node)
    ) {
      setIsOpen(false)
    }
  }, [])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false)
    },
    []
  )

  useEffect(() => {
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleClickOutside, handleKeyDown])

  return (
    <div className={cn('relative w-full min-w-0', className)} ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false)
      }}>
      {label && (
        <label id={`${id}-label`} htmlFor={id} className="block text-xs text-white/60 mb-1.5">{label}</label>
      )}

      <button
        type="button"
        id={id}
        ref={triggerRef}
        role="combobox"
        aria-label={label ? undefined : placeholder}
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-expanded={isOpen && !disabled}
        aria-controls={isOpen && !disabled ? `${id}-list` : undefined}
        aria-activedescendant={isOpen && !disabled && options[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        disabled={disabled}
        onClick={() => {
          setActiveIndex(options.findIndex((option) => option.value === value && !option.disabled))
          setIsOpen((prev) => !prev)
        }}
        onKeyDown={(event) => {
          const enabled = options.flatMap((option, index) => option.disabled ? [] : [index])
          if (event.key === 'Escape') {
            if (isOpen) event.preventDefault()
            setIsOpen(false)
            return
          }
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const current = enabled.indexOf(activeIndex)
            const next = event.key === 'Home' ? enabled[0] : event.key === 'End' ? enabled.at(-1)
              : event.key === 'ArrowDown' ? enabled[(current + 1) % enabled.length]
              : enabled[(current <= 0 ? enabled.length : current) - 1]
            setActiveIndex(next ?? -1)
            setIsOpen(true)
          } else if (isOpen && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            if (activeIndex >= 0) handleSelect(options[activeIndex])
          } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault()
            const now = Date.now()
            const search = (now - searchRef.current.time < 700 ? searchRef.current.text : '') + event.key.toLocaleLowerCase('fr')
            searchRef.current = { text: search, time: now }
            const match = enabled.find((index) => options[index].label.toLocaleLowerCase('fr').startsWith(search))
            if (match !== undefined) setActiveIndex(match)
            setIsOpen(true)
          }
        }}
        className={cn(
          'relative w-full min-h-11 py-2 px-4 rounded-xl border bg-white/[0.03] text-left text-sm transition-all duration-200 flex items-center justify-between gap-2',
          isOpen
            ? 'border-[#FFD700]/50 shadow-[0_0_12px_rgba(255,215,0,0.15)]'
            : 'border-white/[0.08] hover:border-white/[0.12]',
          error && 'border-red-500/50',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <span className={selected ? 'text-white' : 'text-white/60'}>
          {selected ? (
            <span className="flex items-center gap-2 min-w-0 break-words">
              {selected.icon}
              {selected.label}
            </span>
          ) : (
            placeholder
          )}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-white/30 transition-transform duration-200',
            isOpen && 'rotate-180'
          )}
        />
      </button>

      <AnimatePresence>
        {isOpen && !disabled && (
          <motion.div
            id={`${id}-list`}
            role="listbox"
            aria-label={label ?? placeholder}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute z-50 mt-1.5 w-full max-h-60 overflow-auto rounded-xl border border-white/[0.08] bg-[#111116] backdrop-blur-xl shadow-xl"
          >
            {options.map((option, index) => (
              <button
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option.value === value}
                tabIndex={-1}
                key={option.value}
                type="button"
                onClick={() => handleSelect(option)}
                disabled={option.disabled}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => { if (!option.disabled) setActiveIndex(index) }}
                ref={(element) => { if (isOpen && index === activeIndex) element?.scrollIntoView?.({ block: 'nearest' }) }}
                className={cn(
                  'w-full px-4 py-2.5 text-sm text-left flex items-center justify-between gap-2 transition-colors',
                  option.value === value
                    ? 'text-[#FFD700] bg-[#FFD700]/5'
                    : 'text-white/70 hover:text-white hover:bg-white/5',
                  option.disabled && 'opacity-30 cursor-not-allowed'
                  , index === activeIndex && 'outline outline-2 -outline-offset-2 outline-[#FFD700]/70'
                )}
              >
                <span className="flex items-center gap-2">
                  {option.icon}
                  {option.label}
                </span>
                {option.value === value && (
                  <Check className="h-4 w-4 text-[#FFD700]" />
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-red-400">{error}</p>}
    </div>
  )
}

Select.displayName = 'Select'
export default Select
