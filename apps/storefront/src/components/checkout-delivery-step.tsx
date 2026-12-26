import ShippingItemSelector from "@/components/shipping-item-selector"
import { Button } from "@/components/ui/button"
import {
  useSetCartShippingMethod,
  useShippingOptions,
} from "@/lib/hooks/use-checkout"
import { HttpTypes } from "@medusajs/types"
import { useState } from "react"

interface DeliveryStepProps {
  cart: HttpTypes.StoreCart;
  onNext: () => void;
  onBack: () => void;
}

const DeliveryStep = ({ cart, onNext, onBack }: DeliveryStepProps) => {
  const { data: shippingOptions, isLoading, isError } = useShippingOptions({ cart_id: cart.id })
  const setShippingMethodMutation = useSetCartShippingMethod()
  const [choice, setChoice] = useState(cart.shipping_methods?.[0]?.shipping_option_id)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Only offer methods returned by Medusa for this cart and destination.
  const options = isError ? [] : shippingOptions ?? []
  const selectedOptionId = (
    options.find(option => option.id === choice) ??
    options.find(option => option.type?.code === "postal" || option.name.trim().toLowerCase() === "postal") ??
    options[0]
  )?.id

  const handleSubmit = async () => {
    if (!selectedOptionId || isSubmitting) return

    setIsSubmitting(true)
    setShippingMethodMutation.mutate(
      {
        shipping_option_id: selectedOptionId,
      },
      {
        onSuccess: () => {
          onNext()
        },
        onSettled: () => {
          setIsSubmitting(false)
        },
      }
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        {options.map((option) => (
          <ShippingItemSelector
            key={option.id}
            shippingOption={option}
            isSelected={selectedOptionId === option.id}
            handleSelect={setChoice}
            cart={cart}
          />
        ))}
      </div>

      {isLoading && <p role="status">Checking delivery options…</p>}
      {isError && <p role="alert">Couldn’t load delivery options. Please try again.</p>}
      {!isError && shippingOptions?.length === 0 && <p role="status">No delivery options for this address. Go back to check your details.</p>}
      {setShippingMethodMutation.isError && <p role="alert">Couldn’t save your delivery method. Please try again.</p>}
      <div className="flex items-center gap-4">
        <Button variant="secondary" onClick={onBack} disabled={isSubmitting}>
          Back
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={!selectedOptionId || isSubmitting}
        >
          Continue to payment
        </Button>
      </div>
    </div>
  )
}

export default DeliveryStep
