import PolicyPage from "@/components/policy-page"

export default function Privacy() {
  return (
    <PolicyPage
      page="privacy"
      summary="You can browse newsis.lk without an account. This policy explains how Newsis Ceylon Herbal (Pvt) Ltd handles your information when you shop, register or contact us."
    >
      <section>
        <h2>Information we collect</h2>
        <p>
          We collect the details you provide, such as your name, email, phone number, billing and delivery addresses,
          order notes and messages. We also record cart items, purchases, payment status, transaction references and returns.
          Our website and its service providers may receive your IP address, browser type, device details and pages visited.
        </p>
      </section>
      <section>
        <h2>How we use it</h2>
        <p>
          We use your details to manage your account, process and deliver orders, confirm payments, handle returns and answer questions.
          Without the necessary contact and delivery details, we may be unable to fulfil an order.
          We also use records to meet accounting obligations, resolve disputes, prevent misuse and improve the store.
        </p>
      </section>
      <section>
        <h2>Cookies and browser storage</h2>
        <p>
          We use cookies and local storage to remember your region, cart, saved products and sign-in state.
          We use Google Tag Manager to manage website tags, which may collect usage information.
          You can block cookies or clear saved data in your browser. This may sign you out or remove items from your cart.
        </p>
      </section>
      <section>
        <h2>Who receives your information</h2>
        <p>
          We process orders through QTS Commerce and our inventory and accounting systems.
          We share relevant information with service providers for hosting, analytics, payments, messaging and delivery.
          For example, a courier needs your delivery address and contact number. Some providers may process information outside Sri Lanka.
          We may also disclose records when required by law.
        </p>
      </section>
      <section>
        <h2>Payment information and security</h2>
        <p>
          If you select PayHere when available at checkout, we share the order reference, amount, currency
          and relevant contact and billing details with PayHere to process the transaction.
          Card details are entered with the payment provider. Newsis does not store your full card number or security code.
          We use payment status and references to reconcile orders and refunds. See the <a href="https://www.payhere.lk/privacy/">PayHere Privacy Policy</a>.
        </p>
        <p className="mt-3">
          Our store uses HTTPS to protect information in transit. Access to order records is restricted to authorised users.
          Never send us your full card number, security code, PIN, password or one-time code by email or message.
        </p>
      </section>
      <section>
        <h2>Retention and your choices</h2>
        <p>
          We keep information for as long as needed to provide services, resolve claims and meet legal and accounting requirements.
          To request access, correction or deletion, object to processing or withdraw consent where we rely on it,
          email <a href="mailto:info@newsis.lk">info@newsis.lk</a>. We may need to verify your identity and retain records required by law.
          We publish updates here with the revision date.
        </p>
      </section>
    </PolicyPage>
  )
}
