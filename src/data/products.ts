export interface ProductSize {
  label: string;
  price: number;
  image: string;
  link: string;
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
  darazLink: string;
}

export const products: Product[] = [
  {
    id: 'shaving-gel-earth',
    name: 'Newsis Shaving Gel Earth',
    description: 'A crystal-clear shaving gel that provides smooth razor glide.',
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
  },
  {
    id: 'shaving-gel-jupiter',
    name: 'Newsis Shaving Gel Jupiter',
    description: 'A transparent blue shaving gel infused with mint and menthol.',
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
  },
  {
    id: 'after-shave',
    name: 'Newsis After Shave Lotion',
    description: 'A refreshing after shave lotion that helps soothe the skin.',
    gender: 'men',
    category: 'skin',
    image: '/assets/Newsis After Shave 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-arctic-after-shave-350ml-i249452521-s1523251988.html',
  },
  {
    id: 'bayrum',
    name: 'Newsis Bayrum Hair Massage Tonic',
    description: 'A revitalizing hair tonic designed to refresh the scalp.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Bayrum 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-bayrum-massage-tonic-350ml-i238448458-s1452162430.html',
  },
  {
    id: 'ice-cool',
    name: 'Newsis Ice Cool Hair Massage Tonic',
    description: 'A refreshing hair tonic with an intense cooling effect.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Ice Cool 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-ice-cool-massage-tonic-350ml-i252373188-s1540512881.html',
  },
  {
    id: 'uluhal',
    name: 'Newsis Uluhal Massage Tonic',
    description: 'A traditional hair tonic enriched with Fenugreek.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Uluhal Tonic 350 Ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-uluhal-massage-tonic-350ml-i250827549-s1532569708.html',
  },
  {
    id: 'rose-tonic',
    name: 'Newsis Rose Hair Massage Tonic',
    description: 'A refreshing hair tonic infused with delicate rose fragrance.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Rose Tonic 350 ml.jpg',
    price: 575,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-rose-massage-tonic-350ml-i249456766-s1523316352.html',
  },
  {
    id: 'tonico',
    name: 'Newsis Tonico Hair Massage Tonic',
    description: 'A revitalizing hair tonic that refreshes the scalp.',
    gender: 'men',
    category: 'hair',
    image: '/assets/Newsis Tonico 350 ml.jpg',
    price: 430,
    size: '350ml',
    darazLink: 'https://www.daraz.lk/products/newsis-tonico-hair-massage-tonic-i254058841-s1553223632.html',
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
  },
  {
    id: 'aloe-shampoo',
    name: 'Newsis Aloe Vera Shampoo + Conditioner',
    description: 'A nourishing 2-in-1 shampoo and conditioner.',
    gender: 'unisex',
    category: 'hair',
    image: '/assets/Newsis Alovera Shampoo 40ml.jpg',
    price: 90,
    size: '40ml',
    sizes: [
      { label: '40ml', price: 90, image: '/assets/Newsis Alovera Shampoo 40ml.jpg', link: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html' },
      { label: '80ml', price: 170, image: '/assets/Newsis Alovera Shampoo 80ml.jpg', link: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-80ml-i227653264-s1405902311.html' },
    ],
    darazLink: 'https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html',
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
  },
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
