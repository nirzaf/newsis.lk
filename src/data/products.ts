export interface ProductSize {
  label: string;
  price: number;
  image: string;
  link?: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  gender: 'men' | 'unisex';
  category: 'hair' | 'shave' | 'skin' | 'wellness';
  image: string;
  price: number;
  size: string;
  sizes?: ProductSize[];
  darazLink?: string;
  benefits?: string[];
  howToUse?: string;
  ingredients?: string[];
  marketingDetails?: string;
}

export const products: Product[] = [
  {
    id: 'shaving-gel-earth',
    name: 'Newsis Shaving Gel Earth',
    description: 'A crystal-clear shaving gel that provides smooth razor glide, enhanced visibility, and a comfortable shave.',
    gender: 'men',
    category: 'shave',
    image: '/assets/Shaving Gel Earth 300ml.jpg',
    price: 385,
    size: '300ml',
    sizes: [
      { label: '300ml', price: 385, image: '/assets/Shaving Gel Earth 300ml.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-earth-300ml-i249409245.html' },
      { label: '500ml', price: 585, image: '/assets/Shaving Gel Earth 500ml.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-earth-500ml-i225185925.html' },
      { label: '1L', price: 1050, image: '/assets/Shaving Gel Earth 1l.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-earth-1l-i248439064.html' },
    ],
    darazLink: 'https://www.daraz.lk/products/newsis-shaving-gel-earth-300ml-i249409245.html',
    benefits: [
      "Enriched with moisturizing elements to reduce razor burn",
      "Crystal-clear gel allows high visibility during shaving",
      "Softens stubble for a smooth, effort-free razor glide"
    ],
    howToUse: "Wet your face with warm water. Apply a thin, even layer of gel to the area to be shaved. Shave as usual, rinsing the razor frequently. Rinse face thoroughly with cool water afterward.",
    ingredients: [
      "Aqua (Purified Water)",
      "Glycerin",
      "Propylene Glycol",
      "Aloe Barbadensis (Aloe Vera) Leaf Juice",
      "Carbomer",
      "PEG-40 Hydrogenated Castor Oil",
      "Phenoxyethanol",
      "Parfum"
    ],
    marketingDetails: "Experience the ultimate shaving luxury with Newsis Shaving Gel Earth. Designed for the modern man, this crystal-clear gel offers unmatched visibility, allowing you to sculpt and shave with absolute precision. Infused with rich moisturizing elements, it forms a protective barrier that reduces razor burn and irritation. Elevate your morning routine with a clean, effortless glide that leaves your skin feeling smooth, hydrated, and fully revitalized.\n\nFormulated with premium conditioning agents, this gel does more than facilitate a clean shave; it actively nourishes your skin barrier. Whether you are maintaining a clean-shaven look or styling a sharp beard, the non-foaming formula ensures you see exactly where the razor goes, minimizing nicks and cuts. Step out with confidence knowing your skin is protected by Newsis's high-quality Ceylon-made care."
  },
  {
    id: 'shaving-gel-jupiter',
    name: 'Newsis Shaving Gel Jupiter',
    description: 'A transparent blue shaving gel infused with mint and menthol for a refreshing cooling sensation and a precise shave.',
    gender: 'men',
    category: 'shave',
    image: '/assets/Shaving Gel Jupiter 300ml.jpg',
    price: 385,
    size: '300ml',
    sizes: [
      { label: '300ml', price: 385, image: '/assets/Shaving Gel Jupiter 300ml.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-jupiter-300ml-i249409231.html' },
      { label: '500ml', price: 585, image: '/assets/Shaving Gel Jupiter 500ml.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-jupiter-500ml-i227202270.html' },
      { label: '1L', price: 1050, image: '/assets/Shaving Gel Jupiter 1l.jpg', link: 'https://www.daraz.lk/products/newsis-shaving-gel-jupiter-1l-i248425423.html' },
    ],
    darazLink: 'https://www.daraz.lk/products/newsis-shaving-gel-jupiter-300ml-i249409231.html',
    benefits: [
      "Menthol formulation provides a powerful cooling, refreshing post-shave feel",
      "Deeply hydrates the skin to prevent dryness",
      "Allows precise razor control with clear glide visibility"
    ],
    howToUse: "Splash face with warm water. Smooth a small amount of gel over the shaving area. Experience the cooling sensation as you shave. Rinse off with cold water.",
    ingredients: [
      "Aqua",
      "Menthol",
      "Glycerin",
      "PEG-12 Dimethicone",
      "Aloe Vera Extract",
      "Sodium Hydroxide",
      "Mentha Piperita (Peppermint) Oil",
      "Blue 1 (CI 42090)"
    ],
    marketingDetails: "Invigorate your senses and achieve a flawless shave with Newsis Shaving Gel Jupiter. Infused with refreshing mint and cooling menthol, this transparent blue gel delivers an instant burst of cooling freshness. It conditions the skin while softening coarse stubble, ensuring your razor glides effortlessly without causing irritation. Ideal for sensitive skin, it leaves your face feeling incredibly clean, cooled, and energized.\n\nThe high-performance glide technology reduces friction between the blade and your skin, preventing micro-cuts and redness. Perfect for a morning wake-up call or a refreshing evening groom, this shaving gel turns a chore into a spa-like cooling experience. Indulge in premium hydration and active skin calming today."
  },
  {
    id: 'after-shave',
    name: 'Newsis After Shave Lotion',
    description: 'A refreshing after shave lotion that helps soothe the skin after shaving, leaving it feeling cool.',
    gender: 'men',
    category: 'skin',
    image: '/assets/Newsis After Shave 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-arctic-after-shave-350ml-i249452521-s1523251988.html',
    benefits: [
      "Instantly cools and refreshes recently shaved skin",
      "Antiseptic properties help heal minor nicks and cuts",
      "Calms skin redness and shaving irritation"
    ],
    howToUse: "After shaving, rinse face with cold water and pat dry. Pour a small amount into palms, rub hands together, and pat gently onto the shaved areas.",
    ingredients: [
      "Aqua",
      "Alcohol Denat.",
      "Menthol",
      "Allantoin",
      "Glycerin",
      "Witch Hazel Extract",
      "Methylparaben",
      "Parfum"
    ],
    marketingDetails: "Soothe and refresh your skin post-shave with the Newsis After Shave Lotion. Specifically formulated to calm razor irritation and soothe redness, this lotion leaves your skin feeling cool and revitalized. It contains antiseptic properties that help heal minor nicks and cuts, while providing essential hydration to keep your skin smooth, healthy, and subtly scented all day long.\n\nFormulated with cooling menthol and calming allantoin, this light lotion absorbs rapidly without leaving a greasy residue. It tightens pores and forms an invisible shield against dirt and environmental pollutants, keeping your skin clean and fresh. Elevate your post-shave routine with this essential grooming staple."
  },
  {
    id: 'bayrum',
    name: 'Newsis Bayrum Hair Massage Tonic',
    description: 'A revitalizing hair tonic designed to refresh the scalp, nourish hair, and provide an invigorating massage.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Bayrum 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-bayrum-massage-tonic-350ml-i238448458-s1452162430.html',
    benefits: [
      "Stimulates hair roots and scalp blood circulation",
      "Conditions hair, leaving a healthy natural shine",
      "Provides a refreshing aromatherapy experience"
    ],
    howToUse: "Apply a small amount directly to the dry or damp scalp. Massage gently in circular motions using fingertips for 2-3 minutes. Leave on; do not rinse immediately.",
    ingredients: [
      "Aqua",
      "Alcohol Denat.",
      "Pimenta Acris (Bay) Leaf Oil",
      "Glycerin",
      "Menthol",
      "Panthenol",
      "Caramel Color"
    ],
    marketingDetails: "Awaken your scalp and revitalize your hair with Newsis Bayrum Hair Massage Tonic. This traditional hair tonic stimulates the hair roots and improves blood circulation to the scalp, promoting healthier and thicker hair growth. Perfect for daily massage, it conditions the hair shaft and adds a healthy, natural shine while leaving a classic, invigorating bay rum scent that refreshes the mind.\n\nCombining time-tested botanical oils with modern science, our tonic works directly at the root level to strengthen hair fibers. It provides immediate relief from scalp dryness and promotes hair resilience. Experience the refreshing tingling sensation that transforms your daily grooming into a stimulating therapeutic ritual."
  },
  {
    id: 'ice-cool',
    name: 'Newsis Ice Cool Hair Massage Tonic',
    description: 'A refreshing hair tonic with an intense cooling effect that revitalizes the scalp.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Ice Cool 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-ice-cool-massage-tonic-350ml-i252373188-s1540512881.html',
    benefits: [
      "Intense cooling formulation soothes itchy and dry scalps",
      "Refreshes hair roots and reduces scalp heat",
      "Promotes stronger and healthier hair growth"
    ],
    howToUse: "Apply generously to the scalp after hair wash or before bedtime. Massage thoroughly. Enjoy the lasting cooling sensation. Apply daily for best results.",
    ingredients: [
      "Aqua",
      "Alcohol",
      "Menthol Extract",
      "Eucalyptus Globulus Leaf Oil",
      "Glycerin",
      "Fragrance",
      "Green 3 (CI 42053)"
    ],
    marketingDetails: "Treat your scalp to a wave of intense cooling relief with Newsis Ice Cool Hair Massage Tonic. Specifically formulated with menthol and eucalyptus, this tonic instantly cools and soothes dry, itchy, or irritated scalps. Ideal for hot climates, it reduces scalp heat, refreshes the roots, and leaves your hair smelling fresh and feeling completely revitalized.\n\nThis tonic is formulated to provide an active defense against scalp oiliness. Designed to stimulate dormant hair follicles while providing a lasting icy breeze, it encourages healthier, fuller hair development. Turn your evening scalp care into an ultra-cool relaxation session."
  },
  {
    id: 'uluhal',
    name: 'Newsis Uluhal Massage Tonic',
    description: 'A traditional hair tonic enriched with the goodness of Uluhal (Fenugreek) to help nourish.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Uluhal Tonic 350 Ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-uluhal-massage-tonic-350ml-i250827549-s1532569708.html',
    benefits: [
      "Infused with fenugreek extracts to combat dandruff",
      "Nourishes the hair shaft and prevents hair breakage",
      "Soothes scalp inflammation and scales"
    ],
    howToUse: "Apply directly to the scalp and hair roots. Massage gently. Leave it on to absorb. For deep treatment, use daily.",
    ingredients: [
      "Aqua",
      "Trigonella Foenum-Graecum (Fenugreek) Extract",
      "Glycerin",
      "Menthol",
      "Propylene Glycol",
      "Sodium Benzoate"
    ],
    marketingDetails: "Harness the traditional healing power of Fenugreek with Newsis Uluhal Massage Tonic. Enriched with natural fenugreek extracts, this tonic is an effective natural remedy to combat dandruff, soothe scalp scaling, and reduce hair breakage. By deeply nourishing the hair shaft, it restores strength and vitality, leaving you with healthy, flake-free hair and a refreshed scalp.\n\nFor generations, fenugreek has been trusted as a cornerstone of hair wellness in Ceylon. This modern tonic refines that ancient wisdom into a clean, residue-free spray that stimulates follicular growth, reduces scalp itchiness, and deeply conditions your hair. Empower your hair with natural strength and holistic health."
  },
  {
    id: 'rose-tonic',
    name: 'Newsis Rose Hair Massage Tonic',
    description: 'A refreshing hair tonic infused with a delicate rose fragrance to revitalize the scalp.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Rose Tonic 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-rose-massage-tonic-350ml-i249456766-s1523316352.html',
    benefits: [
      "Enriched with premium rose extract for a luxurious floral fragrance",
      "Balances scalp pH levels and controls oiliness",
      "Leaves hair feeling light, soft, and scented"
    ],
    howToUse: "Part your hair and apply the tonic directly to your scalp. Massage gently for a few minutes. Can be used on wet or dry hair.",
    ingredients: [
      "Aqua",
      "Rosa Damascena Flower Water",
      "Glycerin",
      "PEG-40 Hydrogenated Castor Oil",
      "Rose Extract",
      "Phenoxyethanol",
      "Red 33 (CI 17200)"
    ],
    marketingDetails: "Indulge in a luxurious, rose-scented scalp treatment with Newsis Rose Hair Massage Tonic. Infused with premium rose flower water, this tonic balances the scalp's natural pH levels, controls excess sebum, and adds lightweight hydration. Ideal for both men and women, it leaves your hair feeling touchably soft, beautifully scented, and full of natural life.\n\nThe elegant fragrance of Rosa Damascena calms the mind while the nourishing formulation works to restore balance and oil control to your hair roots. It conditions the scalp gently, reducing dandruff and scaling while imparting a brilliant natural shine. Elevate your self-care routine with the soothing properties of rose."
  },
  {
    id: 'tonico',
    name: 'Newsis Tonico Hair Massage Tonic',
    description: 'A revitalizing hair tonic that refreshes the scalp and conditions the hair for a great experience.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Tonico 350 ml.jpg',
    price: 430,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-tonico-hair-massage-tonic-i254058841-s1553223632.html',
    benefits: [
      "Provides scalp stimulation to nourish dormant hair follicles",
      "Restores vitality to dull, thinning hair",
      "Improves overall hair volume and density"
    ],
    howToUse: "Apply to dry or towel-dried hair. Massage into the scalp thoroughly. Style hair as usual. Use twice daily for optimal results.",
    ingredients: [
      "Aqua",
      "Isopropyl Alcohol",
      "Glycerin",
      "Menthol",
      "Biotin",
      "Tocopheryl Acetate (Vitamin E)",
      "Fragrance"
    ],
    marketingDetails: "Combat hair thinning and promote hair volume with Newsis Tonico Hair Massage Tonic. Enriched with Biotin and Vitamin E, this powerful formula stimulates dormant hair follicles and strengthens thinning hair from the roots. Regular massage helps improve scalp vitality, making your hair look fuller, thicker, and healthier.\n\nFormulated for the active gentleman, Tonico offers deep follicular nourishment that reinforces the strength and structure of thinning strands. It controls excess scalp oils and provides a clean, weightless feel, styling your hair with natural vitality and outstanding volume all day."
  },
  {
    id: 'hair-wax',
    name: 'Newsis Hair Wax Power & Spikes',
    description: 'A strong-hold hair wax for defined spikes.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Shaving Hair Styling Wax.jpg',
    price: 680,
    size: '140g',
    darazLink: 'https://www.daraz.lk/products/newsis-power-spikes-styling-hair-wax-04-150g-strong-hold-matte-finish-single-pack-i250808242-s1532579258.html',
    benefits: [
      "Ultra-strong hold that lasts all day",
      "Matte finish for a modern, textured style",
      "Easily washes out without leaving flakes or residue"
    ],
    howToUse: "Rub a small amount of wax between your palms until warm. Work through dry or damp hair, shaping and styling spikes as desired.",
    ingredients: [
      "Aqua",
      "Cera Alba (Beeswax)",
      "Petrolatum",
      "Ceteareth-25",
      "VP/VA Copolymer",
      "Microcrystalline Wax",
      "Kaolin Clay",
      "Fragrance"
    ],
    marketingDetails: "Define and control your style with Newsis Hair Wax Power & Spikes. Offering an ultra-strong hold that lasts all day, this wax lets you shape spikes, define texture, and lock in your look with ease. Formulated with natural beeswax and kaolin clay, it delivers a modern matte finish without any flaking, grease, or stiffness, and easily washes out.\n\nOur advanced weather-resistant formula is designed to withstand humidity and wind, keeping your textured look locked in from morning to night. It provides a natural-looking hold that is flexible enough to restyle when needed, while nourishing your hair fibers. Get ready to power up your styling game with clean, masculine performance."
  },
  {
    id: 'hair-powder',
    name: 'Newsis Hair Styling Powder',
    description: 'A lightweight styling powder for instant volume.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Hair Styling Powder.jpg',
    price: 780,
    size: '5g',
    darazLink: 'https://www.daraz.lk/products/newsis-hair-styling-powder-i314188234-s1893177903.html',
    benefits: [
      "Instant root lift and texture",
      "Gravity-defying volume with natural movement",
      "Controls excess oil on the scalp for a clean look"
    ],
    howToUse: "Shake a small amount of powder directly onto dry hair roots or into your palms. Rub it in and style with your fingers for instant volume.",
    ingredients: [
      "Silica Silylate",
      "VP/VA Copolymer",
      "Aqua",
      "Sodium Benzoate",
      "Citric Acid"
    ],
    marketingDetails: "Achieve gravity-defying volume and instant texture with Newsis Hair Styling Powder. This lightweight, micro-fine powder lifts hair directly at the roots, offering natural movement and a long-lasting hold with a matte finish. Excellent for fine or thinning hair, it controls excess scalp oil, leaving your hair looking clean, thick, and styled.\n\nThis powder provides a texturizing matte lock that feels completely weightless. It absorbs excess oil at the scalp, refreshing your style between washes. Perfect for creating messy, unstructured hairstyles with maximum thickness, it is the ultimate tool for effortless contemporary hair styling."
  },
  {
    id: 'solid-nivaran',
    name: 'Newsis Solid Nivaran',
    description: 'A fast-acting pain relief oil for headaches.',
    gender: 'unisex',
    category: 'wellness',
    image: '/assets/Soil 5ml.jpg',
    price: 190,
    size: '5ml',
    sizes: [
      { label: '5ml', price: 190, image: '/assets/Soil 5ml.jpg', link: 'https://www.daraz.lk/products/newsis-s-oil-premium-solid-nivaran-5ml-fast-acting-pain-relief-oil-for-headache-muscle-pains-i237940504-s1449979795.html' },
      { label: '10ml', price: 360, image: '/assets/Soil 10ml.jpg', link: 'https://www.daraz.lk/products/newsis-s-oil-solid-nivaran-pain-relief-oil-10ml-i237930818-s1449978159.html' },
      { label: '60ml', price: 1590, image: '/assets/Soil 60ml.jpg', link: 'https://www.daraz.lk/products/newsis-s-oil-solid-nivaran-60ml-traditional-pain-relief-oil-for-headaches-muscular-pains-i237829129-s1449865502.html' },
    ],
    darazLink: 'https://www.daraz.lk/products/newsis-s-oil-premium-solid-nivaran-5ml-fast-acting-pain-relief-oil-for-headache-muscle-pains-i237940504-s1449979795.html',
    benefits: [
      "Fast-acting pain relief for tension headaches",
      "Alleviates muscle soreness and neck tension",
      "Convenient travel-friendly bottle for quick relief"
    ],
    howToUse: "Apply a small amount of oil onto temples, forehead, and back of the neck. Massage gently in circular motions. Avoid contact with eyes.",
    ingredients: [
      "Mentha Piperita Oil (Peppermint)",
      "Eucalyptus Globulus Leaf Oil",
      "Cinnamomum Camphora (Camphor)",
      "Pinus Sylvestris (Pine) Oil",
      "Mineral Oil base"
    ],
    marketingDetails: "Relieve tension and headaches instantly with Newsis Solid Nivaran. This premium, fast-acting pain relief oil is blended with natural peppermint, eucalyptus, camphor, and pine oils to soothe muscular tension, headaches, and joint stiffness. Its convenient, travel-friendly bottle makes it easy to carry and apply anytime you need quick, refreshing relief.\n\nFormulated based on traditional herbal remedies, Solid Nivaran penetrates deep into the affected tissues to deliver rapid cooling and relief. Perfect for stress-induced neck tension, joint aches, or sudden headaches, its aromatic blend helps clear your senses and restore calm. Keep it in your bag for reliable, natural relief on the go."
  },
  {
    id: 'aloe-shampoo',
    name: 'Newsis Aloe Vera Shampoo + Conditioner',
    description: 'A nourishing 2-in-1 shampoo and conditioner.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Alovera Shampoo 40ml.jpg',
    price: 120,
    size: '40ml',
    sizes: [
      { label: '40ml', price: 120, image: '/assets/Newsis Alovera Shampoo 40ml.jpg', link: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html' },
      { label: '80ml', price: 210, image: '/assets/Newsis Alovera Shampoo 80ml.jpg', link: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-80ml-i227653264-s1405902311.html' },
    ],
    darazLink: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html',
    benefits: [
      "Dual-action cleanses and deeply conditions hair in one step",
      "Infused with pure Aloe Vera for hydration",
      "Restores silkiness and shine to dry, damaged hair"
    ],
    howToUse: "Apply to wet hair. Massage into a rich lather. Rinse thoroughly. Repeat if necessary. Safe for color-treated hair.",
    ingredients: [
      "Aqua",
      "Sodium Laureth Sulfate",
      "Aloe Barbadensis Leaf Juice",
      "Cocamidopropyl Bleaching",
      "Dimethiconol",
      "Sodium Chloride",
      "Guar Hydroxypropyltrimonium Chloride",
      "Citric Acid"
    ],
    marketingDetails: "Simplify your haircare routine with the Newsis 2-in-1 Aloe Vera Shampoo + Conditioner. Infused with pure Aloe Vera extract, it gently cleanses the scalp while delivering intense hydration and conditioning benefits. It restores silkiness, shine, and manageability to dry or color-treated hair in one quick, easy step.\n\nThe hydrating power of Aloe Vera moisturizes the hair shaft from the inside, preventing split ends and frizz. Its nourishing formula keeps your scalp clean, flake-free, and healthy. Get silky, strong, and beautiful hair with a refreshing natural wash designed for daily use."
  },
  {
    id: 'charcoal-shampoo',
    name: 'Newsis Charcoal Shampoo + Conditioner',
    description: 'A deep cleansing 2-in-1 shampoo and conditioner.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Charcoal Shampoo 40ml.jpg',
    price: 120,
    size: '40ml',
    sizes: [
      { label: '40ml', price: 120, image: '/assets/Newsis Charcoal Shampoo 40ml.jpg' },
      { label: '80ml', price: 210, image: '/assets/Newsis Charcoal Shampoo 80ml.jpg' },
    ],
    benefits: [
      "Dual-action cleanses and deeply conditions hair in one step",
      "Infused with activated charcoal for deep pore cleansing",
      "Removes impurities and excess oil for a refreshed scalp"
    ],
    howToUse: "Apply to wet hair. Massage into a rich lather. Rinse thoroughly. Repeat if necessary. Safe for daily use.",
    ingredients: [
      "Aqua",
      "Sodium Laureth Sulfate",
      "Activated Charcoal Powder",
      "Cocamidopropyl Betaine",
      "Dimethiconol",
      "Sodium Chloride",
      "Guar Hydroxypropyltrimonium Chloride",
      "Citric Acid"
    ],
    marketingDetails: "Simplify your haircare routine with the Newsis 2-in-1 Charcoal Shampoo + Conditioner. Infused with activated charcoal, it deeply cleanses the scalp by drawing out impurities and excess oil, while delivering intense conditioning benefits. It restores vitality, shine, and manageability to your hair in one quick, easy step.\n\nThe purifying power of charcoal revitalizes the hair shaft from the inside, preventing buildup and dullness. Its nourishing formula keeps your scalp clean, refreshed, and healthy. Get strong and beautiful hair with a deep cleansing wash designed for daily use."
  },
  {
    id: 'mixed-berry',
    name: 'Newsis Mixed Berry Facial Scrub',
    description: 'A revitalizing facial scrub with mixed berry extracts.',
    gender: 'unisex',
    category: 'skin',
    image: '/assets/Newsis Mixed Berry Scrub 500ml.jpg',
    price: 980,
    size: '500ml',
    darazLink: 'https://www.daraz.lk/products/newsis-mixed-berry-facial-scrub-500ml-i306129745-s1831828542.html',
    benefits: [
      "Gently exfoliates dead skin cells with natural scrub particles",
      "Infused with antioxidant-rich berry extracts",
      "Brightens complexion and reveals smooth, glowing skin"
    ],
    howToUse: "Dampen face. Apply a small amount of scrub and massage gently in circular motions, avoiding the eye area. Rinse off with warm water. Use 2-3 times a week.",
    ingredients: [
      "Aqua",
      "Stearic Acid",
      "Prunus Armeniaca (Apricot) Seed Powder",
      "Mixed Berry Extract (Strawberry, Raspberry, Blueberry)",
      "Glycerin",
      "Glyceryl Stearate",
      "Phenoxyethanol",
      "Fragrance"
    ],
    marketingDetails: "Exfoliate and brighten your skin with the antioxidant-rich Newsis Mixed Berry Facial Scrub. Packed with strawberry, raspberry, and blueberry extracts, this gentle scrub buffs away dead skin cells, unclogs pores, and reveals a smoother, more radiant complexion. Its rich antioxidants help protect your skin from environmental stressors.\n\nFormulated with natural apricot seed powder, it provides a gentle scrubbing action that removes impurities and smooths rough patches. It refreshes tired skin and boosts cellular renewal, leaving your face feeling touchably soft and visibly glowing. Indulge in the sweet berry aroma and treat your skin to pure vitality."
  },
  {
    id: 'gold-scrub',
    name: 'Newsis Gold Facial Scrub',
    description: 'A luxurious facial scrub with gold-inspired benefits.',
    gender: 'unisex',
    category: 'skin',
    image: '/assets/Newsis Gold Scrub 500ml.jpg',
    price: 1350,
    size: '500ml',
    darazLink: 'https://www.daraz.lk/products/newsis-gold-facial-scrub-500ml-i481988327-s2392022266.html',
    benefits: [
      "Luxurious exfoliating scrub infused with gold-inspired skin boosters",
      "Improves skin elasticity and promotes cellular renewal",
      "Deep cleanses pores to reduce blackheads and impurities"
    ],
    howToUse: "Massage gently onto wet face in upward circular motions. Rinse thoroughly with cool water. Use twice a week for a radiant, golden glow.",
    ingredients: [
      "Aqua",
      "Gold Powder Extract",
      "Juglans Regia (Walnut) Shell Powder",
      "Glycerin",
      "Cetearyl Alcohol",
      "Triethanolamine",
      "Phenoxyethanol",
      "Mica (Gold Shimmer)"
    ],
    marketingDetails: "Experience gold-standard skincare with the luxurious Newsis Gold Facial Scrub. Infused with gold-inspired skin boosters and fine walnut shell powder, this premium scrub gently exfoliates to improve skin elasticity, clear blackheads, and promote cellular renewal. It leaves your skin feeling incredibly soft, youthful, and glowing with a radiant golden shimmer.\n\nFormulated for professional-level skincare at home, this luxurious scrub stimulates microcirculation and promotes skin rejuvenation. It removes dull, dead layers of skin cells to uncover the smooth, vibrant skin beneath, while helping to minimize fine lines. Treat yourself to a golden, spa-like facial treatment."
  },
  {
    id: 'safe-hair-oil',
    name: 'Newsis Safe Hair Oil',
    description: 'A nourishing hair oil for healthy-looking hair.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Safe Hair Oil.jpg',
    price: 280,
    size: '100ml',
    darazLink: 'https://www.daraz.lk/products/newsis-safe-hair-oil-100ml-i277021978-s1651850972.html',
    benefits: [
      "100% natural herbal blend to protect hair from heat damage",
      "Reduces split ends and tames frizzy hair",
      "Strengthens hair roots to reduce hair fall"
    ],
    howToUse: "Apply a few drops to dry or damp hair before styling or use as an overnight scalp treatment. Wash off with a mild shampoo in the morning.",
    ingredients: [
      "Cocos Nucifera (Coconut) Oil",
      "Sesamum Indicum (Sesame) Seed Oil",
      "Amla Extract",
      "Bhringraj Extract",
      "Vitamin E",
      "Fragrance"
    ],
    marketingDetails: "Protect, nourish, and repair your hair with Newsis Safe Hair Oil. This 100% natural herbal blend combining coconut oil, sesame oil, amla, and bhringraj protects your hair from heat damage, tames frizz, and prevents split ends. It strengthens hair roots to reduce hair fall, promoting thicker, shinier, and healthier locks.\n\nFree from harsh chemicals, this oil deeply moisturizes the hair shaft and conditions the scalp to prevent dryness and flakes. It acts as a lightweight styling shield that locks in moisture and guards against heat styling tools and UV rays. Restore the natural beauty and resilience of your hair with this daily organic treatment."
  },
  {
    id: 'castor-oil',
    name: 'Newsis Castor Oil',
    description: 'A rich and nourishing castor oil.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Castor Oil 100ml.jpg',
    price: 550,
    size: '100ml',
    darazLink: 'https://www.daraz.lk/products/newsis-castor-oil-scalp-hair-strengthening-100ml-i235842108-s1442154345.html',
    benefits: [
      "100% pure cold-pressed castor oil",
      "Deeply nourishes hair, eyelashes, and eyebrows",
      "Hydrates dry skin and promotes thick, healthy hair growth"
    ],
    howToUse: "Apply directly to scalp, eyebrows, or eyelashes. For hair, mix with coconut oil for easier application, massage, leave for 30 minutes, then shampoo.",
    ingredients: [
      "100% Pure Ricinus Communis (Castor) Seed Oil"
    ],
    marketingDetails: "Nourish your hair, lashes, and brows from root to tip with Newsis 100% Pure Castor Oil. Cold-pressed to retain its maximum nutrient content, this thick, rich oil is packed with essential fatty acids that promote healthy hair growth, deeply moisturize dry skin, and strengthen eyelashes and eyebrows for a fuller, healthier appearance.\n\nCastor oil is a natural humectant that draws moisture to the skin and hair, providing deep hydration. Its fortifying nutrients coat each strand to protect against environmental damage and breakage. Ideal for promoting fuller lashes and defining brows, this pure oil is a versatile essential for your natural beauty routine."
  },
  {
    id: 'olien-cool',
    name: 'Newsis Olien Cool Hair Oil',
    description: 'A refreshing hair oil with cooling sensation.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Olien Cool Hair Oil.jpg',
    price: 350,
    size: '100ml',
    darazLink: 'https://www.daraz.lk/products/newsis-olien-cool-hair-oil-100ml-i227263285-s1405852430.html',
    benefits: [
      "Cooling herbal hair oil that relaxes the mind and body",
      "Relieves scalp tension and stress",
      "Conditions hair and keeps it soft and manageable"
    ],
    howToUse: "Massage generously into the scalp. Leave on for at least 1 hour before washing, or use as an overnight hair conditioning oil.",
    ingredients: [
      "Aqua",
      "Mineral Oil",
      "Menthol",
      "Camphor Extract",
      "Amla Extract",
      "Herbal Coolant Blend"
    ],
    marketingDetails: "Unwind and condition your hair with Newsis Olien Cool Hair Oil. This relaxing, cooling herbal hair oil is designed to relieve scalp tension and mental stress while conditioning your hair. It leaves your hair soft, smooth, and easy to manage, making it the perfect choice for a soothing head massage.\n\nThe unique blend of herbal coolants and nourishing oils reduces scalp heat and promotes a calm, tranquil state of mind. Excellent for hot days, it refreshes your roots while deeply conditioning dry or damaged hair fibers. Pamper yourself with a relaxing massage that strengthens hair while providing cooling relief."
  },
  {
    id: 'talc',
    name: 'Newsis Jasmine Perfumed Talc',
    description: 'A silky-smooth perfumed talc with jasmine fragrance.',
    gender: 'unisex',
    category: 'skin',
    image: '/assets/Newsis Talc Powder.jpg',
    price: 390,
    size: '200g',
    darazLink: 'https://www.daraz.lk/products/newsis-jasmine-perfumed-talc-200g-i277135497-s1651921934.html',
    benefits: [
      "Silky-smooth texture that keeps skin dry and fresh",
      "Infused with premium, long-lasting Jasmine fragrance",
      "Absorbs excess moisture and prevents chafing"
    ],
    howToUse: "Dust generously over the body after bathing or shower, especially on areas prone to sweating. Keep away from face and nose.",
    ingredients: [
      "Talcum Powder",
      "Magnesium Carbonate",
      "Zinc Oxide",
      "Jasmine Perfume Extract"
    ],
    marketingDetails: "Stay fresh, dry, and elegant all day with Newsis Jasmine Perfumed Talc. Its silky-smooth texture absorbs excess moisture and prevents chafing, while the premium, long-lasting fragrance of sweet Jasmine keeps you smelling clean and beautiful. Perfect for post-bath application.\n\nFormulated with fine-grade talcum powder, this body talc feels light and soft on the skin. It absorbs perspiration efficiently, preventing heat rashes and skin irritation under hot or humid conditions. Wrap yourself in the delicate scent of jasmine and enjoy a fresh, dry feeling that lasts for hours."
  },
  {
    id: 'shaving-cream-mint',
    name: 'Newsis Shaving Cream Mint',
    description: 'A classic shaving cream with a cool minty finish.',
    gender: 'men',
    category: 'shave',
    image: '/assets/Newisis Shaving Cream Mint_3.jpg',
    price: 425,
    size: '125ml',
    darazLink: 'https://www.daraz.lk/products/newsis-mint-shaving-cream-125g-i249437213.html',
    benefits: [
      "Creates a rich, lubricating lather for a clean shave",
      "Mint extract provides an instant cooling effect",
      "Soothes skin and prevents razor cuts"
    ],
    howToUse: "Squeeze a small amount onto a shaving brush or wet palms. Work into a thick lather on face. Shave and rinse face with cool water.",
    ingredients: [
      "Aqua",
      "Stearic Acid",
      "Glycerin",
      "Coconut Fatty Acid",
      "Potassium Hydroxide",
      "Mentha Piperita (Peppermint) Oil",
      "Menthol",
      "Parfum"
    ],
    marketingDetails: "Enjoy a cool, comfortable shave with Newsis Shaving Cream Mint. This classic shaving cream whips up into a rich, lubricating lather that cushions your skin against razor friction. Infused with peppermint oil and menthol, it leaves your face feeling icy cool, smooth, and fully refreshed.\n\nThe dense, creamy lather softens facial hair right from the roots, allowing your blade to slide effortlessly. It moisturizes recently shaved skin, preventing razor burn and irritation. Experience a premium, refreshing shave that clean-cuts coarse hair while calming and cooling your skin."
  },
  {
    id: 'shaving-cream-lemon',
    name: 'Newsis Shaving Cream Lemon',
    description: 'A refreshing shaving cream with zesty lemon fragrance.',
    gender: 'men',
    category: 'shave',
    image: '/assets/Newisis Shaving Cream Lemon_2.jpg',
    price: 425,
    size: '125ml',
    darazLink: 'https://www.daraz.lk/products/newsis-lemon-shaving-cream-125g-i249437207.html',
    benefits: [
      "Formulated with zesty lemon fragrance to energize skin",
      "Rich lather protects skin barrier from razor friction",
      "Leaves skin feeling clean, fresh, and smooth"
    ],
    howToUse: "Apply with a wet shaving brush or hands to generate lather. Shave with clean strokes and rinse face with cool water.",
    ingredients: [
      "Aqua",
      "Stearic Acid",
      "Glycerin",
      "Coconut Fatty Acid",
      "Potassium Hydroxide",
      "Citrus Limon (Lemon) Extract",
      "Sodium Silicate",
      "Parfum"
    ],
    marketingDetails: "Start your day with a burst of zesty energy with Newsis Shaving Cream Lemon. Creating a thick, protective barrier, it minimizes razor drag and prevents irritation. Infused with fresh lemon extract, it deeply cleanses, purifies, and leaves your skin feeling exceptionally clean, smooth, and energized.\n\nFormulated to generate a thick, lubricating foam, this cream cushions the face against razor friction, making it suitable for men prone to redness. The refreshing citrus scent awakens your senses while natural extracts work to clarify and soothe your complexion, resulting in a perfectly smooth finish."
  }
];

export interface Testimonial {
  name: string;
  city: string;
  initial: string;
  quote: string;
}

export const testimonials: Testimonial[] = [
  { name: 'Kasun P.', city: 'Colombo', initial: 'K', quote: 'The Shaving Gel Earth is incredible. It gives a really smooth shave without any irritation.' },
  { name: 'Sanjaya M.', city: 'Anuradhapura', initial: 'S', quote: 'I have been using the Ice Cool Hair Massage Tonic for a month now. The cooling sensation is very refreshing.' },
  { name: 'Dinithi S.', city: 'Kandy', initial: 'D', quote: 'Newsis Solid Nivaran works like magic. It provides very fast relief for headaches.' },
  { name: 'Nisha F.', city: 'Kurunegala', initial: 'N', quote: 'I love the Gold Facial Scrub! The exfoliation is extremely gentle.' },
  { name: 'Harsha R.', city: 'Galle', initial: 'H', quote: 'The Hair Styling Powder has completely changed my daily routine.' },
  { name: 'Anura D.', city: 'Matara', initial: 'A', quote: 'I highly recommend their Castor Oil. It\'s incredibly pure.' },
];

export interface FAQ {
  question: string;
  answer: string;
}

export const faqs: FAQ[] = [
  { question: 'What is Newsis?', answer: 'Newsis is a trusted Sri Lankan brand offering personal care products.' },
  { question: 'Where are products manufactured?', answer: 'In Sri Lanka. ISO 22716:2007 GMP Certified.' },
  { question: 'Where can I purchase?', answer: 'Through our official Daraz store.' },
  { question: 'Suitable for daily use?', answer: 'Yes, formulated for regular use.' },
  { question: 'Contact information?', answer: 'Phone: +94 76 7929085 | Email: info@newsis.lk' },
];
