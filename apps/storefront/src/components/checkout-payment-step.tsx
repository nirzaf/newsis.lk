import PaymentContainer from "@/components/payment-container"
import StripeCardContainer from "@/components/stripe-card-container"
import { Button } from "@/components/ui/button"
import {
  useCartPaymentMethods,
  useInitiateCartPaymentSession,
} from "@/lib/hooks/use-checkout"
import { isStripe as isStripeFunc, getActivePaymentSession, isPaidWithGiftCard } from "@/lib/utils/checkout"
import { HttpTypes } from "@medusajs/types"
import { useCallback, useEffect, useState } from "react"

interface PaymentStepProps {
  cart: HttpTypes.StoreCart;
  onNext: () => void;
  onBack: () => void;
}

const PaymentStep = ({ cart, onNext, onBack }: PaymentStepProps) => {
  const { data: availablePaymentMethods = [], isLoading, isError } = useCartPaymentMethods({
    region_id: cart.region?.id,
  })
  const initiatePaymentSessionMutation = useInitiateCartPaymentSession()

  const activeSession = getActivePaymentSession(cart)

  const [error, setError] = useState<string | null>(null)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState(
    activeSession?.provider_id ?? ""
  )
  const [isPaymentDetailsComplete, setIsPaymentDetailsComplete] =
    useState(false)

  const isStripe = isStripeFunc(selectedPaymentMethod)

  const paidByGiftcard = isPaidWithGiftCard(cart)

  const initiatePaymentSession = useCallback(
    async (method: string) => {
      return initiatePaymentSessionMutation.mutateAsync(
        { provider_id: method },
        {
          onError: (error) => {
            setError(
              error instanceof Error ? error.message : "An error occurred"
            )
          },
        }
      )
    },
    [initiatePaymentSessionMutation]
  )

  const handlePaymentMethodChange = useCallback(
    async (method: string) => {
      setError(null)
      setSelectedPaymentMethod(method)
      setIsPaymentDetailsComplete(false)

      void initiatePaymentSession(method).catch(()=>undefined)
    },
    [initiatePaymentSession]
  )

  // Update selected payment method when payment methods are loaded
  useEffect(() => {
    if (!selectedPaymentMethod && availablePaymentMethods?.length > 0) {
      setSelectedPaymentMethod(availablePaymentMethods[0].id)
      handlePaymentMethodChange(availablePaymentMethods[0].id)
    }
  }, [availablePaymentMethods, selectedPaymentMethod, handlePaymentMethodChange])

  const handleSubmit = useCallback(async () => {
    if (paidByGiftcard) return onNext()
    if (!selectedPaymentMethod) return

    if (activeSession?.provider_id !== selectedPaymentMethod) {
      try { await initiatePaymentSession(selectedPaymentMethod) } catch { return }
    }

    onNext()
  }, [selectedPaymentMethod, activeSession, onNext, initiatePaymentSession, paidByGiftcard])

  return (
    <div className="flex flex-col gap-8">
      {isLoading && <p role="status">Loading payment options…</p>}
      {!paidByGiftcard && !isLoading && (isError || !availablePaymentMethods.length) &&
        <p role="alert">No payment methods are available. Check your address or try again later.</p>}
      {!paidByGiftcard && availablePaymentMethods.length > 0 && (
        <>
          {availablePaymentMethods.map((paymentMethod) => (
            <div key={paymentMethod.id}>
              <PaymentContainer
                paymentProviderId={paymentMethod.id}
                selectedPaymentOptionId={selectedPaymentMethod}
                onClick={() => handlePaymentMethodChange(paymentMethod.id)}
              >
                {isStripeFunc(paymentMethod.id) &&
                  selectedPaymentMethod === paymentMethod.id && (
                    <StripeCardContainer
                      cart={cart}
                      onPaymentDetailsComplete={setIsPaymentDetailsComplete}
                    />
                  )}
              </PaymentContainer>
            </div>
          ))}
        </>
      )}

      {paidByGiftcard && (
        <div className="flex flex-col w-1/3">
          <p className="text-base font-semibold text-zinc-900 mb-1">
            Payment method
          </p>
          <p
            className="text-base font-semibold text-zinc-600"
            data-testid="payment-method-summary"
          >
            Gift card
          </p>
        </div>
      )}

      {error && (
        <div
          className="text-rose-900 text-sm"
          data-testid="payment-method-error-message"
        >
          {error}
        </div>
      )}

      <div className="flex items-center gap-4">
        <Button
          variant="secondary"
          onClick={onBack}
          disabled={initiatePaymentSessionMutation.isPending}
        >
          Back
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={
            (isStripe && (!activeSession || !isPaymentDetailsComplete)) ||
            (!selectedPaymentMethod && !paidByGiftcard) ||
            initiatePaymentSessionMutation.isPending
          }
          data-testid="submit-payment-button"
        >
          {!activeSession && isStripeFunc(selectedPaymentMethod)
            ? "Enter card details"
            : "Review order"}
        </Button>
      </div>
    </div>
  )
}

export default PaymentStep
