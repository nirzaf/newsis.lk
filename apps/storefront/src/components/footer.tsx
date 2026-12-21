import { useLocation } from "@tanstack/react-router"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { useCategories } from "@/lib/hooks/use-categories"
import { department } from "@/lib/utils/catalog"

export default function Footer() {
  const root = "/" + (getCountryCodeFromPath(useLocation().pathname) || "lk")
  const { data } = useCategories()
  return <footer className="store-footer">
    <div className="shop-width">
      <section>
        <a href={root}><img src="/images/wordmark.png" width="140" alt="Newsis"/></a>
        <p>Newsis Ceylon Herbal (Pvt) Ltd<br/>Batugoda, Kandy, Sri Lanka</p>
        <a href="mailto:info@newsis.lk">info@newsis.lk</a>
        <a href="tel:+94767929085">+94 76 792 9085</a>
      </section>
      <nav aria-label="Shop"><h2>Shop</h2>
        <a href={root + "/store"}>All products</a>
        {data?.filter(c => !c.parent_category_id).map(c =>
          <a key={c.id} href={root + "/categories/" + c.handle}>{department(c.name)}</a>)}
      </nav>
      <nav aria-label="Discover"><h2>Discover</h2>
        <a href={root + "/about"}>About Newsis</a>
        <a href={root + "/gallery"}>Gallery</a>
        <a href={root + "/blog"}>Grooming tips</a>
        <a href={root + "/contact"}>Contact us</a>
      </nav>
      <nav aria-label="Help"><h2>Customer care</h2>
        <a href={root + "/faq"}>FAQs</a>
        <a href={root + "/shipping"}>Shipping</a>
        <a href={root + "/returns"}>Returns</a>
        <a href={root + "/terms"}>Terms</a>
        <a href={root + "/privacy"}>Privacy</a>
      </nav>
    </div>
  </footer>
}
