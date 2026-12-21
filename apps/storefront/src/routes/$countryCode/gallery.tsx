import {createFileRoute} from "@tanstack/react-router"
interface GalleryItem {
  image: string;
  title: string;
  category: string;
  span?: boolean;
  isSquare?: boolean;
}

const galleryItems: GalleryItem[] = [
  {
    image: '/assets/banners/After Shave Banner 1.jpg',
    title: 'After Shave Arctic Freshness',
    category: 'New Release',
  },
  {
    image: '/assets/banners/Bayrum Banner 1.jpg',
    title: 'Bayrum Hair Massage Tonic',
    category: 'Signature Series',
  },
  {
    image: '/assets/banners/Newsis Ice Cool Banner.jpg',
    title: 'Ice Cool Hair Massage Tonic',
    category: 'Ice Cool Therapy',
  },
  {
    image: '/assets/banners/Rose Tonic Banner 1.jpg',
    title: 'Rose Hair Massage Tonic',
    category: 'Rose Formulation',
  },
  {
    image: '/assets/banners/Shaving Gel Banner 1.jpg',
    title: 'Newsis Shaving Gel Range',
    category: 'Grooming Essentials',
  },
  {
    image: '/assets/banners/Tonico Hair Tonic 1.jpg',
    title: 'Tonico Hair Massage Tonic',
    category: 'Active Wellness',
  },
  {
    image: '/assets/banners/Uluhal Banner 1.jpg',
    title: 'Uluhal Massage Hair Tonic',
    category: 'Herbal Heritage',
    span: true,
  },
];
export const Route=createFileRoute("/$countryCode/gallery")({component:Gallery})
function Gallery(){
 return <article className="shop-width pt-32 pb-24"><h1 className="text-4xl mb-8">Newsis gallery</h1>
 <div className="grid gap-6 md:grid-cols-2">{galleryItems.map(item=><figure key={item.image}>
 <a href={item.image}><img src={item.image} alt={item.title} loading="lazy" className="w-full"/></a>
 <figcaption className="mt-3">{item.title}</figcaption></figure>)}</div></article>
}
