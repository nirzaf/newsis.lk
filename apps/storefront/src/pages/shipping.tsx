import { deliveryEstimate } from "@/lib/constants/customer-care"

export default function Page(){
 return <article className="shop-width pt-36 pb-24">
   <div className="max-w-2xl space-y-6 leading-7">
    <h1 className="text-4xl mb-8">Delivery</h1>
    <p>{deliveryEstimate}</p>
    <p>Check the available delivery methods and charges at checkout before you place your order.
    If your address has no delivery option or your parcel is late, contact Newsis. Include your order number if you have one.</p>
    <p><a className="underline" href="mailto:info@newsis.lk">info@newsis.lk</a> · <a href="tel:+94767929085">+94 76 792 9085</a></p>
    <a href="/lk/store" className="inline-block underline">Shop the range</a>
   </div>
 </article>
}
