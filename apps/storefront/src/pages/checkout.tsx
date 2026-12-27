import Offers from "@/components/centre-offers"
import { CartEmpty, CartPromo } from "@/components/cart"
import { isPaidWithGiftCard } from "@/lib/utils/checkout"
import { StripeElementsProvider } from "@/components/stripe-elements-provider"
import { Loading } from "@/components/ui/loading"
import { useCart } from "@/lib/hooks/use-cart"
import { type CheckoutStep, CheckoutStepKey } from "@/lib/types/global"
import {
  useLoaderData,
  useLocation,
  useNavigate,
} from "@tanstack/react-router"
import { lazy, Suspense, useCallback, useEffect, useMemo } from "react"

const DeliveryStep = lazy(() => import("@/components/checkout-delivery-step"))
const AddressStep = lazy(() => import("@/components/checkout-address-step"))
const PaymentStep = lazy(() => import("@/components/checkout-payment-step"))
const ReviewStep = lazy(() => import("@/components/checkout-review-step"))
const CheckoutSummary = lazy(() => import("@/components/checkout-summary"))

const Checkout = () => {
  const { step } = useLoaderData({
    from: "/$countryCode/checkout",
  })
  const { data: cart, isLoading: cartLoading } = useCart()
  const location = useLocation()
  const navigate = useNavigate()

  const steps: CheckoutStep[] = useMemo(() => {
    return [
      {
        key: CheckoutStepKey.ADDRESSES,
        title: "Your details",
        description: "Enter your shipping and billing addresses.",
        completed: !!(cart?.shipping_address && cart?.billing_address),
      },
      {
        key: CheckoutStepKey.DELIVERY,
        title: "Delivery method",
        description: "Select a shipping method.",
        completed: !!cart?.shipping_methods?.length,
      },
      {
        key: CheckoutStepKey.PAYMENT,
        title: "Payment",
        description:
          "Select a payment method. You won't be charged until you place your order.",
        completed: !!cart && (isPaidWithGiftCard(cart) || !!cart.payment_collection?.payment_sessions?.length),
      },
      {
        key: CheckoutStepKey.REVIEW,
        title: "Review & place order",
        description: "Review your order details before placing your order.",
        completed: false,
      },
    ]
  }, [cart])

  const currentStepIndex = useMemo(
    () => steps.findIndex((s) => s.key === step),
    [step, steps]
  )

  const goToStep = useCallback(
    (stepKey: CheckoutStepKey) => {
      navigate({
        to: `${location.pathname}?step=${stepKey}`,
        replace: true,
      })
    },
    [navigate, location.pathname]
  )

  useEffect(() => {
    // Determine which step to show based on cart state
    if (!cart) {
      return
    }

    if (
      step !== CheckoutStepKey.ADDRESSES &&
      currentStepIndex >= 0 &&
      !steps[0].completed
    ) {
      goToStep(CheckoutStepKey.ADDRESSES)
      return
    }

    if (
      step !== CheckoutStepKey.DELIVERY &&
      currentStepIndex >= 1 &&
      !steps[1].completed
    ) {
      goToStep(CheckoutStepKey.DELIVERY)
      return
    }

    if (
      step !== CheckoutStepKey.PAYMENT &&
      currentStepIndex >= 2 &&
      !steps[2].completed
    ) {
      goToStep(CheckoutStepKey.PAYMENT)
      return
    }
  }, [cart, steps, step, currentStepIndex, goToStep])

  const handleNext = () => {
    const nextIndex = currentStepIndex + 1
    if (nextIndex < steps.length) {
      goToStep(steps[nextIndex].key)
    }
  }

  const handleBack = () => {
    const prevIndex = currentStepIndex - 1
    if (prevIndex >= 0) {
      goToStep(steps[prevIndex].key)
    }
  }

  const isPaymentOrReview =
    step === CheckoutStepKey.PAYMENT || step === CheckoutStepKey.REVIEW

  useEffect(() => {
    document.getElementById("purchase-step")?.focus({preventScroll:true})
    window.scrollTo({top:0})
  }, [step])

  if (cartLoading) return <div className="purchase-page"><Loading /></div>
  if (!cart?.items?.length) return <div className="purchase-page"><CartEmpty /></div>

  return (
    <div className="shop-width purchase-page">
      <div className="purchase-heading">
        <h1>Checkout</h1>
        <a href={location.pathname.replace(/checkout\/?$/, "cart")}>Edit cart</a>
      </div>
      <Offers location="checkout" />
      <div className="purchase-grid">
        <section className="purchase-form">
          {currentStepIndex === 0 && <CartPromo cart={cart}/>}
          {steps.slice(0,currentStepIndex).map((previous,index) =>
            <button key={previous.key} className="purchase-done" type="button" onClick={()=>goToStep(previous.key)}>
              <span>✓</span><strong>{previous.title}</strong>
              <small>{index===0 ? [cart.shipping_address?.first_name,cart.shipping_address?.city].filter(Boolean).join(" · ") :
                index===1 ? cart.shipping_methods?.[0]?.name : ""}</small>
              <u>Edit</u>
            </button>
          )}
          <div className="purchase-active">
            <h2 tabIndex={-1} id="purchase-step"><span>{currentStepIndex+1}</span>{steps[currentStepIndex].title}</h2>
            <p>{steps[currentStepIndex].description}</p>
          <Suspense fallback={<Loading />}>
            {cartLoading && <Loading />}
            {cart && (
              <>
                {/* Address Step */}
                {step === CheckoutStepKey.ADDRESSES && (
                  <AddressStep cart={cart} onNext={handleNext} />
                )}

                {/* Delivery Step */}
                {step === CheckoutStepKey.DELIVERY && (
                  <DeliveryStep
                    cart={cart}
                    onNext={handleNext}
                    onBack={handleBack}
                  />
                )}

                {/* Payment and Review Steps. The payment step stays mounted during review, so the card details
                    entered in Stripe's payment element can be confirmed when placing the order. */}
                {isPaymentOrReview && (
                  <StripeElementsProvider cart={cart}>
                    <div
                      style={{
                        visibility:
                          step !== CheckoutStepKey.PAYMENT
                            ? "hidden"
                            : "visible",
                        overflow:
                          step !== CheckoutStepKey.PAYMENT ? "hidden" : "auto",
                        height:
                          step !== CheckoutStepKey.PAYMENT ? 0 : "auto",
                      }}
                    >
                      <PaymentStep
                        cart={cart}
                        onNext={handleNext}
                        onBack={handleBack}
                      />
                    </div>
                    {step === CheckoutStepKey.REVIEW && (
                      <ReviewStep cart={cart} onBack={handleBack} />
                    )}
                  </StripeElementsProvider>
                )}
              </>
            )}
          </Suspense>
          </div>
          {steps.slice(currentStepIndex+1).map((next,index)=>
            <div className="purchase-later" key={next.key}><span>{currentStepIndex+index+2}</span>{next.title}</div>)}
        </section>
        <aside className="purchase-review">
          <h2>Your order</h2>
          <Suspense fallback={<Loading />}><CheckoutSummary cart={cart}/></Suspense>
        </aside>
      </div>
    </div>
  )
}

export default Checkout
