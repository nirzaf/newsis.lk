import AddressForm from "@/components/address-form"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { useCustomer } from "@/lib/hooks/use-customer"
import { useSetCartAddresses } from "@/lib/hooks/use-checkout"
import { AddressFormData } from "@/lib/types/global"
import { cartAddress, savedDistrict } from "@/lib/utils/checkout-location"
import { getStoredCountryCode } from "@/lib/utils/region"
import { HttpTypes } from "@medusajs/types"
import { useState } from "react"
import { sdk } from "@/lib/utils/sdk"
import { useQuery } from "@tanstack/react-query"

interface AddressStepProps {
  cart: HttpTypes.StoreCart;
  onNext: () => void;
}

const AddressStep = ({ cart, onNext }: AddressStepProps) => {
  const { data: customer, isLoading: customerLoading } = useCustomer()
  const setAddressesMutation = useSetCartAddresses(cart, customer?.id)
  const [sameAsBilling, setSameAsBilling] = useState(() => {
    const billing = cart.billing_address
    const shipping = cart.shipping_address
    if (!billing || !shipping) return true
    const fields = [
      "first_name", "last_name", "address_1", "address_2",
      "country_code", "province", "city", "postal_code", "phone",
    ] as const
    return savedDistrict(billing) === savedDistrict(shipping) &&
      fields.every(key => (billing[key] || "") === (shipping[key] || ""))
  })
  const [notes,setNotes] = useState(typeof cart.metadata?.notes==="string" ? cart.metadata.notes : "")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isShippingAddressValid, setIsShippingAddressValid] = useState(false)
  const [isBillingAddressValid, setIsBillingAddressValid] = useState(false)
  const [editedEmail, setEmail] = useState<string>()
  const email = editedEmail ?? (cart.email || customer?.email || "")
  const storedCountryCode = getStoredCountryCode()

  // Limit shipping to the countries offered by this cart’s region.
  const { data: allCountries } = useQuery({
    queryKey: ["regions", cart.region_id, "countries"],
    enabled: !cart.region?.countries?.length,
    queryFn: async () => {
      const { regions } = await sdk.store.region.list({
        fields: "countries.*",
      })
      const countries = regions.find(region=>region.id===cart.region_id)?.countries || []
      return countries
    },
  })
  // Get the default country from the cart's region
  const defaultCountryCode = cart.region?.countries?.[0]?.iso_2 || storedCountryCode || ""

  const [shippingAddress, setShippingAddress] = useState<AddressFormData>(() => ({
    first_name: cart.shipping_address?.first_name || "",
    last_name: cart.shipping_address?.last_name || "",
    address_1: cart.shipping_address?.address_1 || "",
    address_2: cart.shipping_address?.address_2 || "",
    district: savedDistrict(cart.shipping_address),
    city: cart.shipping_address?.city || "",
    postal_code: cart.shipping_address?.postal_code || "",
    province: cart.shipping_address?.province || "",
    country_code:
      cart.shipping_address?.country_code || defaultCountryCode,
    phone: cart.shipping_address?.phone || "",
  }))
  const [billingAddress, setBillingAddress] = useState<AddressFormData>(() => ({
    first_name: cart.billing_address?.first_name || "",
    last_name: cart.billing_address?.last_name || "",
    address_1: cart.billing_address?.address_1 || "",
    address_2: cart.billing_address?.address_2 || "",
    district: savedDistrict(cart.billing_address),
    city: cart.billing_address?.city || "",
    postal_code: cart.billing_address?.postal_code || "",
    province: cart.billing_address?.province || "",
    country_code: cart.billing_address?.country_code || defaultCountryCode,
    phone: cart.billing_address?.phone || "",
  }))



  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (isSubmitting || !isFormValid()) return

    setIsSubmitting(true)

    try {
      await setAddressesMutation.mutateAsync({
        email: email.trim(),
        metadata: { notes: notes.trim() },
        shipping_address: cartAddress(shippingAddress, cart.shipping_address),
        billing_address: cartAddress(sameAsBilling ? shippingAddress : billingAddress, cart.billing_address),
      })
      onNext()
    } catch {
      // Error handled by mutation
    } finally {
      setIsSubmitting(false)
    }
  }

  const isFormValid = () => {
    const emailValid = !customerLoading && email.trim() && email.includes("@")

    return (
      emailValid &&
      isShippingAddressValid &&
      (isBillingAddressValid || sameAsBilling)
    )
  }



  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={handleSubmit} className="flex flex-col gap-8">
        {/* Email */}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="block text-sm font-medium">
            Email Address
          </label>
          <Input
            id="email" autoComplete="email" required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
            className="w-full"
          />
          <p className="text-xs text-zinc-600">
            We’ll email your order updates here.{!customer && !customerLoading && " Guest checkout does not create a login."}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-zinc-900 !text-base font-semibold">
            Shipping Address
          </h3>
          {/* Shipping Address */}
          <AddressForm
            addressFormData={shippingAddress}
            setAddressFormData={setShippingAddress}
            countries={cart.region?.countries?.length ? cart.region.countries : allCountries}
            setIsFormValid={setIsShippingAddressValid}
          />
        </div>

        {/* Billing Address Checkbox */}
        <div className="flex items-center gap-x-2">
          <Checkbox
            id="same_as_billing"
            type="checkbox"
            checked={sameAsBilling}
            onChange={(e) => setSameAsBilling(!!e.target.checked)}
          />
          <label htmlFor="same_as_billing" className="text-sm">
            Billing address is the same as shipping address
          </label>
        </div>

        {/* Billing Address (if different) */}
        {!sameAsBilling && (
          <div className="flex flex-col gap-2">
            <h3 className="text-zinc-900 !text-base font-semibold">
              Billing Address
            </h3>
            <AddressForm
              idPrefix="billing-"
              addressFormData={billingAddress}
              setAddressFormData={setBillingAddress}
              countries={cart.region?.countries?.length ? cart.region.countries : allCountries}
              setIsFormValid={setIsBillingAddressValid}
            />
          </div>
        )}

        <label className="purchase-notes">Order notes (optional)
          <textarea value={notes} maxLength={500} onChange={e=>setNotes(e.target.value)}
            rows={2} placeholder="Delivery instructions or landmarks"/>
        </label>
        {setAddressesMutation.isError && <p role="alert">Couldn’t save your details. Check your address and try again.</p>}
        <div className="flex">
          <Button type="submit" disabled={!isFormValid() || isSubmitting}>
            Continue to delivery
          </Button>
        </div>
      </form>
    </div>
  )
}

export default AddressStep
