import {createFileRoute} from "@tanstack/react-router"
import { findProductLinks } from "@/lib/data/product-links"
import { absolute, pageCache, pageHead } from "@/lib/seo/head"
import { imageGallery } from "@/lib/seo/structured-data"
import { getSiteUrl } from "@/lib/utils/site"

interface GalleryItem {
  image: string;
  alt: string;
  /** Path after the country code. */
  link: string;
  title: string;
  category: string;
  span?: boolean;
  isSquare?: boolean;
}

const galleryItems: GalleryItem[] = [
  {
    image: "/assets/banners/After Shave Banner 1.jpg",
    alt: "Yellow Newsis After Shave bottle on a rock in front of snowy mountains, with the words Feel the Arctic Freshness",
    link: "/products/after-shave",
    title: "After Shave Arctic Freshness",
    category: "New Release",
  },
  {
    image: "/assets/banners/Bayrum Banner 1.jpg",
    alt: "Black Newsis Bayrum hair tonic bottle surrounded by splashing water on a dark red background",
    link: "/products/bayrum",
    title: "Bayrum Hair Massage Tonic",
    category: "Signature Series",
  },
  {
    image: "/assets/banners/Newsis Ice Cool Banner.jpg",
    alt: "Blue Newsis Ice Cool hair tonic bottle among ice crystals and splashing water",
    link: "/products/ice-cool",
    title: "Ice Cool Hair Massage Tonic",
    category: "Ice Cool Therapy",
  },
  {
    image: "/assets/banners/Rose Tonic Banner 1.jpg",
    alt: "Pink Newsis Rose hair tonic bottle with roses and falling petals",
    link: "/products/rose-tonic",
    title: "Rose Hair Massage Tonic",
    category: "Rose Formulation",
  },
  {
    image: "/assets/banners/Shaving Gel Banner 1.jpg",
    alt: "Newsis Shaving Gel Jupiter and Earth pump bottles on a light grey background",
    link: "/categories/shave",
    title: "Newsis Shaving Gel Range",
    category: "Grooming Essentials",
  },
  {
    image: "/assets/banners/Tonico Hair Tonic 1.jpg",
    alt: "White Newsis Tonico massage tonic bottle beside smooth grey stones and green leaves",
    link: "/products/tonico",
    title: "Tonico Hair Massage Tonic",
    category: "Active Wellness",
  },
  {
    image: "/assets/banners/Uluhal Banner 1.jpg",
    alt: "Green Newsis Uluhal massage tonic bottle with splashing water, leaves and fenugreek seeds",
    link: "/products/uluhal",
    title: "Uluhal Massage Hair Tonic",
    category: "Herbal Heritage",
    span: true,
  },
]
const PRODUCT = "/products/"
export const Route=createFileRoute("/$countryCode/gallery")({
  loader: async ({ params }) => {
    const handles = galleryItems.flatMap(item => item.link.startsWith(PRODUCT) ? [item.link.slice(PRODUCT.length)] : [])
    return { handles: (await findProductLinks(params.countryCode, handles)).map(product => product.handle) }
  },
  headers: pageCache,
  head: ({ params }) => {
    const siteUrl = getSiteUrl()
    return pageHead("gallery", siteUrl, params.countryCode, page => imageGallery({
      ...page, images: galleryItems.map(item => ({ url: absolute(siteUrl, item.image), name: item.title, caption: item.alt })),
    }))
  },
  component:Gallery,
})
function Gallery(){
 const { handles } = Route.useLoaderData()
 const { countryCode } = Route.useParams()
 const linked = (link: string) => !link.startsWith(PRODUCT) || handles.includes(link.slice(PRODUCT.length))
 return <article className="shop-width pt-32 pb-24"><h1 className="text-4xl mb-8">Newsis gallery</h1>
 <div className="grid gap-6 md:grid-cols-2">{galleryItems.map((item,index)=><figure key={item.image}>
 <a href={encodeURI(item.image)} aria-label={"Open the full image: " + item.title}><img src={encodeURI(item.image)} alt={item.alt} width="2172" height="724" loading={index < 2 ? "eager" : "lazy"} className="w-full h-auto"/></a>
 <figcaption className="mt-3">{linked(item.link) ? <a className="underline underline-offset-4" href={"/" + countryCode + item.link}>{item.title}</a> : item.title}</figcaption></figure>)}</div></article>
}
