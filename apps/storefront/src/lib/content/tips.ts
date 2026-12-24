export type Tip = {
  id: number
  /** Fragment on the Grooming Tips page. */
  slug: string
  /** Handles of products the text names. A page links only to those that are still published. */
  products: string[]
  category_handle: string
  title: string
  excerpt: string
  category: string
  readTime: string
  content: string[]
}

export const tips: Tip[] = [
  {
    id: 1,
    slug: "the-perfect-shave",
    products: ["shaving-gel-earth", "shaving-gel-jupiter", "after-shave"],
    category_handle: "shave",
    title: "The Perfect Shave: A Masterclass",
    excerpt: "Avoid razor burn and skin irritation by mastering the fundamental rules of shaving. Get the closest shave of your life with Newsis Shaving Gel.",
    category: "Shaving",
    readTime: "4 min read",
    content: [
      "No matter where you live or what your skin type is, a great shave comes down to preparation. Rushing the process is the primary cause of razor burn, redness, and ingrown hairs. Your skin needs to be properly prepped before the blade ever touches it.",
      "The key to a flawless shave is starting with a clean, softened canvas. Wash your face with warm water to open up the pores and soften the facial hair. This dramatically reduces the resistance against your razor blade, leading to a much smoother glide.",
      "Apply a generous layer of Newsis Shaving Gel. Unlike traditional, heavy foaming creams that obscure your view, a high-quality transparent gel provides a sleek, breathable, and deeply hydrating barrier. It allows the blade to glide effortlessly, minimizing friction and protecting against micro-cuts.",
      "Always shave with the grain first. If you need a closer finish, reapply the gel before gently going across or against the grain. Finish with a splash of cool water to close the pores, followed by a lightweight, non-greasy aftershave to lock in moisture and soothe the skin."
    ]
  },
  {
    id: 2,
    slug: "all-day-style",
    products: [],
    category_handle: "hair",
    title: "Maintaining Your Style All Day",
    excerpt: "Whether you want a textured look or a sharp pompadour, learn how to keep your hair perfectly styled from morning until night.",
    category: "Styling",
    readTime: "3 min read",
    content: [
      "There is nothing more frustrating than spending time styling your hair in the morning, only to have it fall flat a few hours later. A long-lasting hairstyle isn't just about the product you use; it's about how you apply it.",
      "To lock in your look, you need a reliable styling product that provides formidable hold without feeling crunchy. This is where Styling Partner Wax 04 comes into play. Its advanced formulation is designed specifically to provide a strong, flexible hold that lasts throughout your busy day.",
      "For the best results, always apply the wax to completely dry hair. Any residual dampness from your shower will compromise the hold and dilute the product. Warm a small amount of wax between your palms until it becomes completely clear and pliable, then work it evenly from the roots to the tips.",
      "Focus on building structure at the base of the hair rather than just coating the top. This internal support is what keeps your style standing tall. Keep a comb handy for quick touch-ups if the wind messes with your flow, and your hair will look as good at dinner as it did at breakfast."
    ]
  },
  {
    id: 3,
    slug: "dry-scalp-care",
    products: ["uluhal"],
    category_handle: "hair",
    title: "Combating Scalp Dryness and Irritation",
    excerpt: "Frequent showering and environmental changes can ruin your scalp. Discover how to restore essential moisture and long-term health.",
    category: "Hair Care",
    readTime: "5 min read",
    content: [
      "A dry, itchy, or flaky scalp is a common problem faced by men worldwide. Environmental changes, hard water, and frequent showering can easily strip the scalp of its natural, protective oils, leading to irritation and discomfort.",
      "A healthy head of hair starts at the roots. Ignoring scalp health can lead to weakened hair follicles and eventually thinning hair. To reverse the damage caused by daily wear and tear, you need to introduce deep, restorative nourishment into your routine.",
      "Integrating Newsis Uluhal Massage Tonic into your regimen is a game-changer. Formulated with potent herbal extracts, it penetrates deep into the scalp to replenish lost moisture, balance oil production, and soothe stressed skin.",
      "Apply the tonic directly to the scalp after a gentle towel-dry. Spend at least two minutes massaging it in using circular motions with your fingertips. This not only ensures maximum absorption of the nutrients but also stimulates blood flow to the hair follicles, promoting stronger, more resilient hair growth."
    ]
  },
  {
    id: 4,
    slug: "ice-cool-scalp-treatment",
    products: ["ice-cool"],
    category_handle: "hair",
    title: "The Instant Chill Charge",
    excerpt: "Start your mornings with an energizing blast. Why an ice-cool scalp treatment is the ultimate wake-up call for your daily routine.",
    category: "Wellness",
    readTime: "2 min read",
    content: [
      "Sometimes a cup of coffee just isn't enough to kickstart your morning. When you need to shake off the grogginess or recover after an intense gym session, your scalp—which houses thousands of nerve endings—is the perfect target for a full-body refresh.",
      "The Newsis Ice Cool Hair Tonic is engineered precisely for these moments. It delivers a deeply penetrating, frosty sensation that provides immediate, invigorating relief and wakes up your senses instantly.",
      "It is more than just a temporary chill; the tonic actively revitalizes tired hair roots and cuts through excess oil build-up. The result is a profoundly clean, breathable scalp and a burst of energy that leaves you feeling completely refreshed.",
      "Keep a bottle handy for post-workout recovery or as a morning pick-me-up. Just a few drops massaged into the roots will leave you feeling recharged, focused, and ready to tackle the rest of your day."
    ]
  }
]

export const tipsForProduct = (handle: string) => tips.filter(tip => tip.products.includes(handle))
