import type { policies } from "@/lib/constants/customer-care"

/** One place for the names, defaults and page copy used by search engines and link previews. */
export const SEO = {
  brand: "NEWSIS",
  titleSuffix: "NEWSIS Sri Lanka",
  tagline: "NEWSIS is a Sri Lankan personal care and grooming brand.",
  locale: "en_LK",
  language: "en-LK",
  country: "Sri Lanka",
  socialImage: { path: "/images/social.jpg", width: 1200, height: 630, alt: "NEWSIS, a Sri Lankan personal care and grooming brand" },
  organization: {
    legalName: "Newsis Ceylon Herbal (Pvt) Ltd",
    logo: "/images/newsis.png",
    email: "info@newsis.lk",
    telephone: "+94767929085",
    street: "No. 406/2 A, Batugoda",
    city: "Kandy",
    countryCode: "LK",
  },
} as const

export type SocialImage = { path: string; alt: string; width?: number; height?: number }

type PageCopy = { title: string; description: string; name: string; image?: SocialImage }

type PolicyPath = keyof typeof policies

/** Pages without catalogue data. Every entry is indexable and is listed in the sitemap. */
export const PAGES = {
  offers: {
    name: "Offers",
    title: "Personal Care & Grooming Offers | NEWSIS Sri Lanka",
    description: "Browse current NEWSIS offers on personal care and grooming products in Sri Lanka. Find eligible products, coupon codes and offer terms before you shop.",
  },
  about: {
    name: "About",
    title: "About NEWSIS Ceylon Herbal | NEWSIS Sri Lanka",
    description: "Newsis Ceylon Herbal makes personal care products in Kandy, Sri Lanka, including hair tonics, shaving gels, skincare and wellness products.",
    image: { path: "/images/range.jpg", width: 1264, height: 1244, alt: "The NEWSIS personal care range" },
  },
  blog: {
    name: "Grooming Tips",
    title: "Grooming Tips for Shaving, Hair & Scalp Care | NEWSIS Sri Lanka",
    description: "Practical NEWSIS grooming tips on shaving preparation, all-day hair styling, dry scalp care and cooling hair tonics.",
    image: { path: "/assets/banners/Shaving Gel Banner 1.jpg", alt: "NEWSIS Shaving Gel Earth and Jupiter" },
  },
  gallery: {
    name: "Gallery",
    title: "Product Gallery | NEWSIS Sri Lanka",
    description: "See NEWSIS campaign images for After Shave, Bayrum, Ice Cool, Rose, Tonico and Uluhal hair tonics, and the shaving gel range.",
    image: { path: "/assets/banners/Rose Tonic Banner 1.jpg", alt: "NEWSIS Rose Hair Massage Tonic" },
  },
  faq: {
    name: "FAQ",
    title: "Frequently Asked Questions | NEWSIS Sri Lanka",
    description: "Answers to common questions about the NEWSIS brand, where products are made, daily use, buying and contacting the team.",
  },
  contact: {
    name: "Contact",
    title: "Contact Us | NEWSIS Sri Lanka",
    description: "Contact the NEWSIS team in Kandy, Sri Lanka by phone or email for product questions and help with an order.",
  },
  shipping: {
    name: "Shipping",
    title: "Delivery Information | NEWSIS Sri Lanka",
    description: "Estimated delivery times for in-stock NEWSIS orders within Sri Lanka, delivery charges and what to do if a parcel is late.",
  },
  returns: {
    name: "Returns",
    title: "Return & Refund Policy | NEWSIS Sri Lanka",
    description: "How to return unopened products within 7 days, report a problem, cancel an order or request a refund from NEWSIS.",
  },
  payments: {
    name: "Payments",
    title: "Payments | NEWSIS Sri Lanka",
    description: "How to pay for an order on NEWSIS.lk and who to contact if you need help with a payment.",
  },
  privacy: {
    name: "Privacy Policy",
    title: "Privacy Policy | NEWSIS Sri Lanka",
    description: "How NEWSIS handles personal information, orders, payments and cookies, and how to exercise your privacy choices.",
  },
  terms: {
    name: "Terms",
    title: "Business Terms & Conditions | NEWSIS Sri Lanka",
    description: "Read the terms for shopping on NEWSIS.lk, including prices, payments, delivery, cancellations and disputes.",
  },
} as const satisfies Record<PolicyPath, PageCopy> & Record<string, PageCopy>

export type PageKey = keyof typeof PAGES

export const HOME = {
  title: "NEWSIS | Personal Care & Grooming in Sri Lanka",
  description: "Discover NEWSIS Sri Lanka's range of personal care, hair care and grooming products. Explore everyday essentials and shop online at NEWSIS.lk.",
}

export const SHOP = {
  name: "All products",
  title: "Shop Personal Care & Grooming Products | NEWSIS Sri Lanka",
  description: "Browse every NEWSIS product: hair tonics, hair oils, shampoo, shaving gels and creams, skin care and wellness oils, with prices in Sri Lankan rupees.",
}

/**
 * Copy for categories whose names are too short to stand alone in a search result.
 * It describes product types in the live catalogue. Other categories use the general pattern.
 */
export const CATEGORY_COPY: Record<string, { title: string; description: string; image?: SocialImage }> = {
  hair: {
    title: "Hair Care Products in Sri Lanka | NEWSIS",
    description: "Shop NEWSIS hair care in Sri Lanka: hair massage tonics, hair oils, castor oil, shampoo, hair wax and styling powder.",
    image: { path: "/images/categories/hair.jpg", width: 600, height: 600, alt: "NEWSIS hair care products" },
  },
  shave: {
    title: "Shaving Products in Sri Lanka | NEWSIS",
    description: "Shop NEWSIS shaving gels and shaving creams in Sri Lanka, with sizes, prices and availability.",
    image: { path: "/images/categories/shave.jpg", width: 600, height: 600, alt: "NEWSIS shaving products" },
  },
  skin: {
    title: "Skin & Body Care Products in Sri Lanka | NEWSIS",
    description: "Shop NEWSIS skin and body care in Sri Lanka, including after shave lotion, facial scrubs and perfumed talc.",
    image: { path: "/images/categories/skin.jpg", width: 600, height: 600, alt: "NEWSIS skin and body care products" },
  },
  wellness: {
    title: "Wellness Products in Sri Lanka | NEWSIS",
    description: "Shop NEWSIS wellness products in Sri Lanka, with sizes, prices and availability.",
    image: { path: "/images/categories/wellness.jpg", width: 600, height: 600, alt: "NEWSIS wellness products" },
  },
}

/** Pages that belong to one shopper or one session. They must never be indexed or stored in a shared cache. */
export const PRIVATE_PATH = /^\/(?:[a-z]{2}\/)?(?:cart|checkout|account|order)(?:\/|$)/i

export const CACHE = {
  /** Anonymous pages. The short stale window limits how long an old price or stock level can be shown. */
  page: "public, max-age=0, s-maxage=60, stale-while-revalidate=60",
  discovery: "public, max-age=3600",
  none: "private, no-store",
}
