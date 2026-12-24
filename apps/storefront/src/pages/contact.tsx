import { businessAddress } from "@/lib/constants/customer-care"

export default function Page(){
 return <article className="shop-width pt-36 pb-24">
   <div className="max-w-2xl space-y-6 leading-7">
    <h1 className="text-4xl mb-8">Contact Newsis</h1>
    <address className="not-italic">Newsis Ceylon Herbal (Pvt) Ltd<br/>{businessAddress}</address>
    <p>For product questions or help with an order, contact our team in Sri Lanka. Please include your order number if you have one.</p>
    <p><a className="underline" href="mailto:info@newsis.lk">info@newsis.lk</a> · <a href="tel:+94767929085">+94 76 792 9085</a></p>
    <a href="/lk/store" className="inline-block underline">Shop the range</a>
   </div>
 </article>
}
