import PolicyPage from "@/components/policy-page"
import { deliveryEstimate } from "@/lib/constants/customer-care"
import { useParams } from "@tanstack/react-router"

export default function Terms() {
  const { countryCode } = useParams({ from: "/$countryCode" })
  return (
    <PolicyPage
      page="terms"
      summary="These terms apply when you use newsis.lk and buy products directly from Newsis Ceylon Herbal (Pvt) Ltd in Sri Lanka."
    >
      <section>
        <h2>Using this store</h2>
        <p>
          By placing an order, you agree to these terms. You must be able to enter into a binding agreement
          or have a parent or guardian place the order for you. Use the store lawfully and only with permission
          from the owner of any account or payment method you use.
        </p>
      </section>
      <section>
        <h2>Choosing products and placing orders</h2>
        <p>
          Check the product description, size, quantity and availability before ordering.
          Enter accurate contact and delivery information and review your order before submitting it.
          Keep your order reference. If you spot a mistake, contact us promptly so we can check whether it can be corrected before dispatch.
          If a product description or price is incorrect, we will contact you before proceeding with any change.
          We may decline or cancel an order if we cannot verify the payment or suspect fraud.
        </p>
      </section>
      <section>
        <h2>Prices and payments</h2>
        <p>
          Prices are in Sri Lankan rupees (LKR). Review the order total, including any discounts, delivery charges and applicable taxes,
          before placing your order. By confirming an online payment, you authorise the total shown to be charged to your selected payment method.
          If you choose PayHere when available, PayHere processes your payment. Newsis remains responsible for the sale, delivery and customer support.
          If a payment is interrupted or appears twice, contact us with your order number and payment reference before paying again.
        </p>
      </section>
      <section>
        <h2>Availability and delivery</h2>
        <p>
          Orders are subject to stock and delivery availability. If we cannot supply an item, we will contact you to discuss
          the available options or arrange a refund for any amount paid for that item.
          {deliveryEstimate} Courier delays may affect the estimate. Contact us before ordering if you need to confirm delivery timing or fees.
          Report missing or damaged parcels with your order reference.
        </p>
      </section>
      <section>
        <h2>Product information and website content</h2>
        <p>
          Colours may vary by screen. Check the package label for ingredients, directions and warnings before use.
          Newsis and its licensors retain rights to their names, images and other site content.
          Ask permission before reproducing that material for commercial purposes, except where permitted by law.
        </p>
      </section>
      <section>
        <h2>Cancellations, returns and refunds</h2>
        <p>
          Contact us before dispatch to request cancellation. For unopened products, you can request a change-of-mind return within 7 days of delivery.
          Our <a href={`/${countryCode}/returns`}>Return &amp; Refund Policy</a> explains how to report faulty items, request a replacement and check shipping costs and refund timing.
        </p>
      </section>
      <section>
        <h2>Account security and privacy</h2>
        <p>
          Keep your sign-in details private and tell us if you suspect unauthorised use.
          Our <a href={`/${countryCode}/privacy`}>Privacy Policy</a> explains how we handle your personal information and how to contact us about it.
        </p>
      </section>
      <section>
        <h2>Questions and disputes</h2>
        <p>
          Email <a href="mailto:info@newsis.lk">info@newsis.lk</a> or call <a href="tel:+94767929085">+94 76 792 9085</a> with
          your order reference and a description of the issue. Contact Newsis directly for purchase disputes, including orders paid through PayHere.
          We will review the order and discuss a resolution with you.
          Sri Lankan law governs these terms. Nothing here limits your statutory consumer rights or your right to pursue a complaint.
          If we update these terms, the version in effect when you placed your order continues to apply to that order.
        </p>
      </section>
    </PolicyPage>
  )
}
