import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

// Local shadcn/ui Button with the NEWSIS primary and outline variants.
const variants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl min-h-11 font-semibold disabled:pointer-events-none disabled:opacity-60 focus-visible:ring-2',
  {
    variants: {
      variant: {
        default: 'bg-[#006050] text-white hover:bg-[#004d42]',
        outline: 'border border-[#cbdedb] bg-white text-[#00584b]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)
export function Button({
  className,
  variant,
  type = 'button',
  ...props
}: ComponentProps<'button'> & VariantProps<typeof variants>) {
  return (
    <button
      type={type}
      data-slot="button"
      className={twMerge(clsx(variants({ variant }), className))}
      {...props}
    />
  )
}
