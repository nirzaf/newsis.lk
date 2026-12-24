import PolicyPage from "@/components/policy-page"

export default function Returns() {
  return (
    <PolicyPage
      page="returns"
      summary="Changed your mind? You can request a return of an unopened product within 7 days of delivery. If we sent the wrong item or it arrived damaged or defective, we cover return shipping."
    >
      <section>
        <h2>How to request a return</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Email <a href="mailto:info@newsis.lk">info@newsis.lk</a> or call <a href="tel:+94767929085">+94 76 792 9085</a>.
            Give us your order number, delivery date, product name, quantity and reason for the return.
          </li>
          <li>
            Keep the product and packaging. For a damaged or incorrect item, a photo of the item and label helps us investigate.
            Wait for our return address and shipping instructions before sending anything.
          </li>
          <li>
            Pack the goods securely and keep your shipping receipt. We check returned items against your order and confirm the outcome with you.
          </li>
        </ol>
      </section>
      <section>
        <h2>Unopened products</h2>
        <p>
          For a change of mind, contact us within 7 days of receiving your order.
          Keep the product unused and unopened in its original packaging with any seals intact.
          You pay the return shipping cost. We refund the item price only, excluding the original delivery charge.
          For hygiene reasons, opened personal care products are ineligible for change-of-mind returns.
          To request an exchange, follow the same steps within 7 days and tell us which item you would prefer.
          We will confirm availability and any price difference before you send the item back.
        </p>
      </section>
      <section>
        <h2>Wrong, damaged or defective items</h2>
        <p>
          Tell us as soon as you discover a problem, including a missing item. Stop using a product that appears faulty.
          The 7-day change-of-mind limit and unopened condition do not apply to these claims.
          We cover return shipping for our errors, damage or defects. You can request a replacement if available or a refund,
          including applicable original delivery charges.
        </p>
      </section>
      <section>
        <h2>Refund amount and timing</h2>
        <p>
          We confirm the amount based on what you paid for the affected items, including any applicable discounts.
          We initiate approved refunds within 7 business days of approval.
          The date the funds reach you depends on your bank and payment method.
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            <strong>PayHere card payments.</strong> If you paid by card through PayHere, we return the funds to the same card.
            A same-day reversal may appear as a void. Once PayHere processes a delayed refund,
            your bank may take another 5–10 days or longer to show the credit.
          </li>
          <li>
            <strong>Non-card payments.</strong> We arrange repayment directly with you, including for non-card payments made through PayHere.
          </li>
        </ul>
      </section>
      <section>
        <h2>Cancellations and other purchases</h2>
        <p>
          If you need to cancel, contact us before dispatch so we can check whether the order can still be stopped.
          If it has shipped, follow the return process above. This policy covers purchases on newsis.lk.
          For purchases from another retailer or marketplace, start with that seller. Your rights under applicable consumer law remain unaffected.
        </p>
      </section>
    </PolicyPage>
  )
}
