import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { serve } from '@hono/node-server';
import { html } from 'hono/html';

const app = new Hono();

// Serve static assets from the assets folder
app.use('/assets/*', serveStatic({ root: './' }));

// Main page
app.get('/', (c) => {
  return c.html(html`<!DOCTYPE html>
<html lang="en" class="scroll-smooth">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Newsis | Premium Skincare & Cosmetics</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet">
    <script src="https://unpkg.com/lucide@latest"></script>
    <script>
        tailwind.config = {
            theme: {
                extend: {
                    fontFamily: {
                        sans: ['Inter', 'sans-serif'],
                        serif: ['Playfair Display', 'serif'],
                    },
                    colors: {
                        newsis: {
                            50: '#f6f6f6',
                            900: '#0b0b0b',
                            accent: '#d4af37',
                        }
                    }
                }
            }
        }
    </script>
    <style>
        ::-webkit-scrollbar { width: 8px; }
        ::-webkit-scrollbar-track { background: #0b0b0b; }
        ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 4px; border: 2px solid #0b0b0b; }
        ::-webkit-scrollbar-thumb:hover { background: rgba(212, 175, 55, 0.3); }
        .img-zoom-hover:hover img { transform: scale(1.06); }
        .liquid-glass {
            background: linear-gradient(135deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0.01) 100%);
            backdrop-filter: blur(24px) saturate(170%);
            -webkit-backdrop-filter: blur(24px) saturate(170%);
            border: 1px solid rgba(255, 255, 255, 0.08);
            box-shadow: 0 12px 40px 0 rgba(0, 0, 0, 0.4);
        }
        .liquid-glass-gold {
            background: linear-gradient(135deg, rgba(212, 175, 55, 0.08) 0%, rgba(212, 175, 55, 0.02) 100%);
            backdrop-filter: blur(24px) saturate(170%);
            -webkit-backdrop-filter: blur(24px) saturate(170%);
            border: 1px solid rgba(212, 175, 55, 0.18);
            box-shadow: 0 12px 40px 0 rgba(212, 175, 55, 0.03);
        }
        @keyframes float-fluid {
            0%, 100% { transform: translateY(0px) scale(1) rotate(0deg); }
            33% { transform: translateY(-30px) scale(1.15) rotate(120deg); }
            66% { transform: translateY(15px) scale(0.9) rotate(240deg); }
        }
        .fluid-blob-1 { animation: float-fluid 22s ease-in-out infinite; }
        .fluid-blob-2 { animation: float-fluid 28s ease-in-out infinite alternate; }
        .gloss-highlight {
            position: relative;
            overflow: hidden;
        }
        .gloss-highlight::before {
            content: '';
            position: absolute;
            top: 0;
            left: -150%;
            width: 100%;
            height: 100%;
            background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.15) 50%, rgba(255, 255, 255, 0) 100%);
            transform: skewX(-30deg);
            transition: 0.8s cubic-bezier(0.19, 1, 0.22, 1);
            pointer-events: none;
            z-index: 5;
        }
        .gloss-highlight:hover::before { left: 150%; }
    </style>
</head>
<body class="bg-newsis-900 text-newsis-50 font-sans antialiased selection:bg-newsis-accent selection:text-newsis-900">

    <!-- Navigation -->
    <nav class="fixed w-full z-50 top-0 transition-all duration-500 backdrop-blur-xl bg-newsis-900/60 border-b border-white/5" id="navbar">
        <div class="max-w-7xl mx-auto px-6 lg:px-8">
            <div class="flex items-center justify-between h-20">
                <div class="flex-shrink-0 flex items-center">
                    <img src="/assets/Newsis%20Logo%20white.png" alt="Newsis Logo" class="h-8 md:h-10 w-auto object-contain">
                </div>
                <div class="hidden md:block">
                    <div class="ml-10 flex items-baseline space-x-1 py-1 px-1 rounded-full border border-white/5 bg-white/5 backdrop-blur-md text-sm font-medium tracking-wide">
                        <a href="#" class="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">Home</a>
                        <a href="#about" class="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">About Us</a>
                        <a href="#collection" class="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">Shop</a>
                        <a href="#philosophy" class="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">Our Philosophy</a>
                        <a id="nav-contact-link" class="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300 cursor-pointer">Contact</a>
                    </div>
                </div>
                <div class="flex items-center gap-4">
                    <button id="mobile-menu-btn" class="md:hidden p-2.5 text-gray-300 hover:text-white rounded-full bg-white/5 border border-white/10 backdrop-blur-md transition-all focus:outline-none">
                        <i data-lucide="menu" class="w-5 h-5"></i>
                    </button>
                </div>
            </div>
        </div>
        <div id="mobile-menu" class="hidden md:hidden bg-newsis-900/95 border-b border-white/10 px-6 py-5 space-y-3 backdrop-blur-xl">
            <a href="#" class="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors mobile-nav-link">Home</a>
            <a href="#about" class="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors mobile-nav-link">About Us</a>
            <a href="#collection" class="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors mobile-nav-link">Shop</a>
            <a href="#philosophy" class="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors mobile-nav-link">Our Philosophy</a>
            <a id="mobile-contact-link" class="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors cursor-pointer">Contact</a>
        </div>
    </nav>

    <!-- Hero Section -->
    <section class="relative h-screen flex items-center justify-center overflow-hidden">
        <div class="absolute inset-0 z-0">
            <div class="w-full h-full bg-gradient-to-br from-newsis-900 via-[#1a1a2e] to-newsis-900"></div>
            <div class="absolute inset-0 bg-gradient-to-t from-newsis-900 via-newsis-900/50 to-transparent"></div>
        </div>
        <div class="absolute inset-0 overflow-hidden pointer-events-none z-[1]">
            <div class="absolute top-[20%] left-[15%] w-96 h-96 rounded-full bg-newsis-accent/15 blur-[120px] fluid-blob-1"></div>
            <div class="absolute bottom-[20%] right-[10%] w-[500px] h-[500px] rounded-full bg-newsis-accent/10 blur-[150px] fluid-blob-2"></div>
        </div>
        <div class="relative z-10 text-center px-6 max-w-4xl mx-auto mt-20">
            <div class="liquid-glass rounded-3xl p-8 md:p-12 border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl">
                <span class="uppercase tracking-[0.4em] text-xs font-semibold text-newsis-accent mb-4 block">Inspired by the Essence of Care</span>
                <h1 class="text-4xl md:text-7xl font-serif font-bold text-white mb-6 leading-tight drop-shadow-md">Complete Personal Care for Everyday Confidence</h1>
                <p class="text-base md:text-lg text-gray-300 mb-10 max-w-2xl mx-auto font-light leading-relaxed">Explore our premium range of personal care solutions, thoughtfully developed with quality ingredients and modern expertise for exceptional results.</p>
                <a href="#collection" class="gloss-highlight inline-flex items-center justify-center px-10 py-4 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-white border border-transparent rounded-full hover:bg-newsis-accent hover:shadow-[0_0_30px_rgba(212,175,55,0.4)]">
                    View Catalog
                </a>
            </div>
        </div>
    </section>

    <!-- About Us Section -->
    <section id="about" class="py-24 bg-[#080808] relative overflow-hidden">
        <div class="absolute top-0 left-0 w-[600px] h-[600px] bg-newsis-accent/5 rounded-full blur-[140px] -translate-y-1/2 -translate-x-1/4"></div>
        <div class="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
            <div class="text-center mb-20">
                <span class="uppercase tracking-[0.3em] text-sm font-medium text-newsis-accent mb-4 block">Our Story</span>
                <h2 class="text-3xl md:text-5xl font-serif font-bold text-white">About Newsis</h2>
            </div>
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-16 mb-24">
                <div class="space-y-6 text-gray-300 font-light leading-relaxed text-lg">
                    <p>At Newsis, we believe that personal care is more than a daily routine—it's an expression of confidence, well-being, and self-care. As a proudly Sri Lankan brand, we are dedicated to creating high-quality personal care products that combine trusted ingredients, thoughtful formulations, and consistent performance.</p>
                    <p>Our product range includes grooming essentials, hair care, skincare, facial scrubs, shaving products, hair oils, styling products, and wellness solutions designed to meet the everyday needs of men and women alike.</p>
                    <p>Every Newsis product is developed with a commitment to quality, reliability, and customer satisfaction. From refreshing grooming essentials to nourishing hair and skin care solutions, we strive to deliver products that help people look and feel their best every day.</p>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
                        <div class="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700">
                            <i data-lucide="target" class="w-32 h-32 text-newsis-accent"></i>
                        </div>
                        <div>
                            <h3 class="text-2xl font-serif text-newsis-accent mb-4 relative z-10">Our Mission</h3>
                            <p class="text-sm text-gray-300 leading-relaxed relative z-10 font-light">To provide high-quality, affordable personal care products that enhance everyday confidence while maintaining the highest standards of quality, safety, and customer satisfaction.</p>
                        </div>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
                        <div class="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700">
                            <i data-lucide="eye" class="w-32 h-32 text-newsis-accent"></i>
                        </div>
                        <div>
                            <h3 class="text-2xl font-serif text-newsis-accent mb-4 relative z-10">Our Vision</h3>
                            <p class="text-sm text-gray-300 leading-relaxed relative z-10 font-light">To become one of Sri Lanka's most trusted personal care brands, recognized for innovation, quality, and products that improve the daily lives of our customers.</p>
                        </div>
                    </div>
                </div>
            </div>

            <div class="mb-12">
                <div class="text-center mb-16 max-w-3xl mx-auto">
                    <h3 class="text-3xl md:text-4xl font-serif text-white mb-6">Why Choose Newsis?</h3>
                    <p class="text-gray-400 font-light leading-relaxed text-lg">At Newsis, we are committed to creating personal care products that combine quality, reliability, and everyday practicality. Every product is thoughtfully developed to help you look and feel your best.</p>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="award" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Premium Quality</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">Our products are carefully formulated and manufactured with attention to quality, ensuring consistent performance you can rely on.</p>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="layers" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Wide Product Range</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">From grooming essentials and hair care to skincare and wellness products, Newsis offers solutions for the everyday needs of men and women.</p>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="heart" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Trusted Everyday Care</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">We focus on creating products that fit seamlessly into your daily routine, delivering comfort, confidence, and convenience.</p>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="lightbulb" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Innovation with Purpose</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">We continuously improve our products to meet evolving customer needs while maintaining our commitment to quality and value.</p>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="map-pin" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Proudly Sri Lankan</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">Newsis is a Sri Lankan brand dedicated to serving local consumers with products developed to suit their everyday lifestyles.</p>
                    </div>
                    <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                        <div class="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                            <i data-lucide="shopping-bag" class="w-6 h-6"></i>
                        </div>
                        <h4 class="text-white font-serif text-xl mb-3">Easy & Secure Shopping</h4>
                        <p class="text-gray-400 text-sm leading-relaxed font-light">Explore our complete product range on our website and purchase through our official Daraz store, where secure payment, reliable delivery, and order tracking make shopping simple and convenient.</p>
                    </div>
                </div>
                <div class="mt-20 text-center relative z-10">
                    <p class="text-2xl md:text-4xl font-serif text-white mb-10"><span class="text-newsis-accent italic">Newsis</span> — Quality Care. Everyday Confidence.</p>
                    <a href="#collection" class="gloss-highlight inline-flex items-center justify-center px-10 py-5 text-sm font-bold tracking-widest text-newsis-900 uppercase transition-all duration-500 bg-newsis-accent rounded-full hover:bg-white hover:shadow-[0_0_20px_rgba(255,255,255,0.4)] hover:-translate-y-1">
                        Explore Shop
                    </a>
                </div>
            </div>
        </div>
    </section>

    <!-- Product Showcase Section -->
    <section id="collection" class="py-24 bg-newsis-900 relative">
        <div class="max-w-7xl mx-auto px-6 lg:px-8">
            <div class="flex flex-col md:flex-row justify-between items-end mb-16 gap-6">
                <div>
                    <h2 class="text-3xl md:text-5xl font-serif font-bold text-white mb-4">Signature Series</h2>
                    <p class="text-gray-400 max-w-xl">Explore our full lineup. Select your preferred size to view pricing variations.</p>
                </div>
                <div class="flex gap-2 p-1.5 rounded-full border border-white/5 bg-white/5 backdrop-blur-md">
                    <button data-filter="all" class="filter-btn px-6 py-2.5 rounded-full text-xs uppercase tracking-widest bg-newsis-accent text-newsis-900 font-bold transition-all duration-300">All</button>
                    <button data-filter="men" class="filter-btn px-6 py-2.5 rounded-full text-xs uppercase tracking-widest text-gray-400 hover:text-white transition-all duration-300">Men's</button>
                    <button data-filter="unisex" class="filter-btn px-6 py-2.5 rounded-full text-xs uppercase tracking-widest text-gray-400 hover:text-white transition-all duration-300">Unisex</button>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                <!-- Product 1 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Shaving%20Gel%20Earth%20300ml.jpg" alt="Newsis Shaving Gel Earth" onerror="this.src='https://placehold.co/400x500/e5e5e5/1a1a1a?text=Shaving+Gel+Earth'" class="product-img object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Shaving Gel Earth</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A crystal-clear shaving gel that provides smooth razor glide, enhanced visibility, and a comfortable shave while helping protect the skin from irritation.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white price-display">LKR 385.00</span>
                                <div class="relative">
                                    <select class="size-selector bg-white/5 border border-white/10 text-white text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:bg-white/10 transition-colors">
                                        <option value="385.00" data-image="/assets/Shaving%20Gel%20Earth%20300ml.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-earth-300ml-i249409245.html" class="bg-newsis-900 text-white">300ml</option>
                                        <option value="585.00" data-image="/assets/Shaving%20Gel%20Earth%20500ml.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-earth-500ml-i225185925.html" class="bg-newsis-900 text-white">500ml</option>
                                        <option value="1050.00" data-image="/assets/Shaving%20Gel%20Earth%201l.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-earth-1l-i248439064.html" class="bg-newsis-900 text-white">1L</option>
                                    </select>
                                    <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-white/50 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                                </div>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-shaving-gel-earth-300ml-i249409245.html" target="_blank" rel="noopener noreferrer" class="daraz-btn gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 2 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Shaving%20Gel%20Jupiter%20300ml.jpg" alt="Newsis Shaving Gel Jupiter" class="product-img object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Shaving Gel Jupiter</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A transparent blue shaving gel infused with mint and menthol for a refreshing cooling sensation, smooth razor glide, and a precise, comfortable shave.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white price-display">LKR 385.00</span>
                                <div class="relative">
                                    <select class="size-selector bg-white/5 border border-white/10 text-white text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:bg-white/10 transition-colors">
                                        <option value="385.00" data-image="/assets/Shaving%20Gel%20Jupiter%20300ml.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-jupiter-300ml-i249409231.html" class="bg-newsis-900 text-white">300ml</option>
                                        <option value="585.00" data-image="/assets/Shaving%20Gel%20Jupiter%20500ml.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-jupiter-500ml-i227202270.html" class="bg-newsis-900 text-white">500ml</option>
                                        <option value="1050.00" data-image="/assets/Shaving%20Gel%20Jupiter%201l.jpg" data-link="https://www.daraz.lk/products/newsis-shaving-gel-jupiter-1l-i248425423.html" class="bg-newsis-900 text-white">1L</option>
                                    </select>
                                    <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-white/50 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                                </div>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-shaving-gel-jupiter-300ml-i249409231.html" target="_blank" rel="noopener noreferrer" class="daraz-btn gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 3 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20After%20Shave%20350%20ml.jpg" alt="Newsis After Shave Lotion" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis After Shave Lotion</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A refreshing after shave lotion that helps soothe the skin after shaving, leaving it feeling cool, comfortable, and revitalized.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 575.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-arctic-after-shave-350ml-i249452521-s1523251988.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 4 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Bayrum%20350%20ml.jpg" alt="Newsis Bayrum Hair Massage Tonic" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Bayrum Hair Massage Tonic</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A revitalizing hair tonic designed to refresh the scalp, nourish hair, and provide an invigorating massage experience for healthier-looking hair.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 575.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-bayrum-massage-tonic-350ml-i238448458-s1452162430.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 5 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Ice%20Cool%20350%20ml.jpg" alt="Newsis Ice Cool Hair Massage Tonic" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Ice Cool Hair Massage Tonic</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A refreshing hair tonic with an intense cooling effect that revitalizes the scalp, invigorates the senses, and leaves hair feeling fresh and energized.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 575.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-ice-cool-massage-tonic-350ml-i252373188-s1540512881.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 6 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Uluhal%20Tonic%20350%20Ml.jpg" alt="Newsis Uluhal Massage Tonic" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Uluhal Massage Tonic</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A traditional hair tonic enriched with the goodness of Uluhal (Fenugreek) to help nourish the scalp, strengthen hair, and promote healthy-looking hair.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 575.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-uluhal-massage-tonic-350ml-i250827549-s1532569708.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 7 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Rose%20Tonic%20350%20ml.jpg" alt="Newsis Rose Hair Massage Tonic" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Rose Hair Massage Tonic</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A refreshing hair tonic infused with a delicate rose fragrance to revitalize the scalp, condition the hair, and leave a long-lasting feeling of freshness.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 575.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-rose-massage-tonic-350ml-i249456766-s1523316352.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 8 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Tonico%20350%20ml.jpg" alt="Newsis Tonico Hair Massage Tonic" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Tonico Hair Massage Tonic</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A revitalizing hair tonic that refreshes the scalp, conditions the hair, and provides an invigorating massage experience for healthier-looking, refreshed hair.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 430.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">350ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-tonico-hair-massage-tonic-i254058841-s1553223632.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 9 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Shaving%20Hair%20Styling%20Wax.jpg" alt="Newsis Hair Wax Power & Spikes" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Hair Wax Power & Spikes</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A strong-hold hair wax designed to create defined spikes, textured styles, and long-lasting control with a natural-looking finish.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 680.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">140g</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-power-spikes-styling-hair-wax-04-150g-strong-hold-matte-finish-single-pack-i250808242-s1532579258.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 10 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Hair%20Styling%20Powder.jpg" alt="Newsis Hair Styling Powder" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Hair Styling Powder</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A lightweight styling powder that adds instant volume, texture, and natural-looking hold for effortlessly styled hair throughout the day.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 780.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">5g</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-hair-styling-powder-i314188234-s1893177903.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 11 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Soil%205ml.jpg" alt="Newsis Solid Nivaran" class="product-img object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Solid Nivaran</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A fast-acting pain relief oil formulated to help ease headaches, muscle aches, and everyday discomfort while providing a soothing and refreshing sensation.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white price-display">LKR 190.00</span>
                                <div class="relative">
                                    <select class="size-selector bg-white/5 border border-white/10 text-white text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:bg-white/10 transition-colors">
                                        <option value="190.00" data-image="/assets/Soil%205ml.jpg" data-link="https://www.daraz.lk/products/newsis-s-oil-premium-solid-nivaran-5ml-fast-acting-pain-relief-oil-for-headache-muscle-pains-i237940504-s1449979795.html" class="bg-newsis-900 text-white">5ml</option>
                                        <option value="360.00" data-image="/assets/Soil%2010ml.jpg" data-link="https://www.daraz.lk/products/newsis-s-oil-solid-nivaran-pain-relief-oil-10ml-i237930818-s1449978159.html" class="bg-newsis-900 text-white">10ml</option>
                                        <option value="1590.00" data-image="/assets/Soil%2060ml.jpg" data-link="https://www.daraz.lk/products/newsis-s-oil-solid-nivaran-60ml-traditional-pain-relief-oil-for-headaches-muscular-pains-i237829129-s1449865502.html" class="bg-newsis-900 text-white">60ml</option>
                                    </select>
                                    <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-white/50 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                                </div>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-s-oil-premium-solid-nivaran-5ml-fast-acting-pain-relief-oil-for-headache-muscle-pains-i237940504-s1449979795.html" target="_blank" rel="noopener noreferrer" class="daraz-btn gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 12 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Alovera%20Shampoo%2040ml.jpg" alt="Newsis Aloe Vera Shampoo + Conditioner" class="product-img object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Aloe Vera Shampoo + Conditioner</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A nourishing 2-in-1 shampoo and conditioner enriched with Aloe Vera to gently cleanse, hydrate, and leave hair soft, smooth, and healthy-looking.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white price-display">LKR 90.00</span>
                                <div class="relative">
                                    <select class="size-selector bg-white/5 border border-white/10 text-white text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:bg-white/10 transition-colors">
                                        <option value="90.00" data-image="/assets/Newsis%20Alovera%20Shampoo%2040ml.jpg" data-link="https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html" class="bg-newsis-900 text-white">40ml</option>
                                        <option value="170.00" data-image="/assets/Newsis%20Alovera%20Shampoo%2080ml.jpg" data-link="https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-80ml-i227653264-s1405902311.html" class="bg-newsis-900 text-white">80ml</option>
                                    </select>
                                    <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-white/50 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                                </div>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-anti-dandruff-shampoo-40ml-i261988964-s1588216380.html" target="_blank" rel="noopener noreferrer" class="daraz-btn gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 13 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Mixed%20Berry%20Scrub%20500ml.jpg" alt="Newsis Mixed Berry Facial Scrub" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Mixed Berry Facial Scrub</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A revitalizing facial scrub enriched with mixed berry extracts to gently exfoliate, remove impurities, and reveal smoother, fresher-looking skin.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 980.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">500ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-mixed-berry-facial-scrub-500ml-i306129745-s1831828542.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 14 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Gold%20Scrub%20500ml.jpg" alt="Newsis Gold Facial Scrub" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Gold Facial Scrub</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A luxurious facial scrub enriched with gold-inspired skincare benefits to gently exfoliate, remove impurities, and reveal smoother, more radiant-looking skin.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 1350.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">500ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-gold-facial-scrub-500ml-i481988327-s2392022266.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 15 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Safe%20Hair%20Oil.jpg" alt="Newsis Safe Hair Oil" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Safe Hair Oil</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A nourishing hair oil formulated to help moisturize the scalp, strengthen hair, and enhance natural shine for healthy-looking, manageable hair.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 280.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">100ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-safe-hair-oil-100ml-i277021978-s1651850972.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 16 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Castor%20Oil%20100ml.jpg" alt="Newsis Castor Oil" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Castor Oil</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A rich and nourishing castor oil that helps moisturize the scalp and hair, promoting softness, shine, and healthy-looking hair.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 550.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">100ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-castor-oil-scalp-hair-strengthening-100ml-i235842108-s1442154345.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 17 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Olien%20Cool%20Hair%20Oil.jpg" alt="Newsis Olien Cool Hair Oil" onerror="this.src='https://placehold.co/400x500/e5e5e5/1a1a1a?text=Olien+Cool+Hair+Oil'" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Olien Cool Hair Oil</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A refreshing hair oil with a cooling sensation that helps nourish the scalp, condition the hair, and leave it feeling fresh, smooth, and revitalized.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 350.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">100ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-olien-cool-hair-oil-100ml-i227263285-s1405852430.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 18 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="unisex">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newsis%20Talc%20Powder.jpg" alt="Newsis Jasmine Perfumed Talc" onerror="this.src='https://placehold.co/400x500/e5e5e5/1a1a1a?text=Jasmine+Perfumed+Talc'" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Unisex</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Jasmine Perfumed Talc</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A silky-smooth perfumed talc infused with a delicate jasmine fragrance to keep your skin feeling fresh, dry, and beautifully scented throughout the day.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 390.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">200g</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-jasmine-perfumed-talc-200g-i277135497-s1651921934.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 19 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newisis%20Shaving%20Cream%20Mint_3.jpg" alt="Newsis Shaving Cream Mint" onerror="this.src='https://placehold.co/400x500/e5e5e5/1a1a1a?text=Shaving+Cream+Mint'" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Shaving Cream Mint</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A rich shaving cream infused with refreshing mint to create a smooth lather, enhance razor glide, and provide a cool, comfortable shaving experience.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 425.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">125ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-mint-shaving-cream-125g-i249409249.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Product 20 -->
                <div class="product-card liquid-glass group flex flex-col rounded-2xl overflow-hidden hover-border-newsis-accent/50 transition-all duration-500 img-zoom-hover" data-category="men">
                    <div class="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
                        <img src="/assets/Newisis%20Shaving%20Cream%20Lemon_2.jpg" alt="Newsis Shaving Cream Lemon" onerror="this.src='https://placehold.co/400x500/e5e5e5/1a1a1a?text=Shaving+Cream+Lemon'" class="object-cover object-center w-full h-full transition-all duration-300">
                        <div class="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">Men's</div>
                    </div>
                    <div class="p-6 flex flex-col flex-grow">
                        <h3 class="text-xl font-serif text-white mb-2">Newsis Shaving Cream Lemon</h3>
                        <p class="text-gray-400 text-sm mb-6 leading-relaxed font-light">A refreshing shaving cream enriched with a zesty lemon fragrance to create a rich lather, ensure smooth razor glide, and leave skin feeling fresh and revitalized.</p>
                        <div class="mt-auto">
                            <div class="flex items-center justify-between pt-4 border-t border-white/5">
                                <span class="text-2xl font-light text-white">LKR 425.00</span>
                                <span class="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">125ml</span>
                            </div>
                            <a href="https://www.daraz.lk/products/newsis-lemon-shaving-cream-125g-i249437207.html" target="_blank" rel="noopener noreferrer" class="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]">
                                Buy on Daraz
                            </a>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <!-- Philosophy Section -->
    <section id="philosophy" class="py-24 bg-[#080808] relative overflow-hidden">
        <div class="absolute top-0 right-0 w-[800px] h-[800px] bg-newsis-accent/5 rounded-full blur-[140px] -translate-y-1/2 translate-x-1/3"></div>
        <div class="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
                <div class="liquid-glass p-3 rounded-3xl border border-white/10">
                    <img src="/assets/Group.jpg" alt="Newsis Product Lineup" class="rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] transition-all duration-700 object-cover w-full h-auto max-h-[600px]">
                </div>
                <div class="liquid-glass p-8 md:p-12 rounded-3xl border border-white/10 backdrop-blur-xl">
                    <span class="uppercase tracking-[0.2em] text-xs font-bold text-newsis-accent mb-4 block">The Newsis Standard</span>
                    <h2 class="text-4xl md:text-5xl font-serif font-bold text-white mb-6">Inspired by quality. Defined by care.</h2>
                    <p class="text-gray-300 mb-6 text-base font-light leading-relaxed">We believe great personal care is built on trust, quality, and purpose. Every Newsis product is thoughtfully crafted to deliver effective performance, refined experiences, and lasting confidence. By combining innovation with a dedication to everyday wellbeing, we create personal care solutions that people can rely on, day after day.</p>
                    <p class="text-gray-300 mb-8 text-base font-light leading-relaxed">Crafted with care. Trusted with confidence.</p>
                    <div class="grid grid-cols-2 gap-8 py-8 border-t border-white/10">
                        <div>
                            <h4 class="text-white font-serif text-2xl mb-2 block">100%</h4>
                            <p class="text-xs text-gray-400 uppercase tracking-wider">Cruelty Free</p>
                        </div>
                        <div>
                            <h4 class="text-white font-serif text-2xl mb-2 block">ISO 22716:2007</h4>
                            <p class="text-xs text-gray-400 uppercase tracking-wider">GMP Certified Company</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <!-- Customer Feedbacks Section -->
    <section id="feedbacks" class="py-24 bg-newsis-900 relative overflow-hidden">
        <div class="max-w-7xl mx-auto px-6 lg:px-8">
            <div class="text-center mb-16">
                <span class="uppercase tracking-[0.3em] text-sm font-medium text-newsis-accent mb-4 block">Testimonials</span>
                <h2 class="text-3xl md:text-5xl font-serif font-bold text-white">Customer Feedback</h2>
                <p class="text-gray-400 mt-4 max-w-xl mx-auto font-light">See how our premium formulation range is elevating daily personal routines all over Sri Lanka.</p>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"The Shaving Gel Earth is incredible. It gives a really smooth shave without any irritation. Love that I can easily order it in different sizes via Daraz. Highly recommended!"</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">K</div>
                        <div><h4 class="text-white text-sm font-medium">Kasun P.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">Colombo</span></div>
                    </div>
                </div>
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"I have been using the Ice Cool Hair Massage Tonic for a month now. The cooling sensation is very refreshing, especially in this weather. Will definitely be repurchasing."</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">S</div>
                        <div><h4 class="text-white text-sm font-medium">Sanjaya M.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">ANURADHAPURA</span></div>
                    </div>
                </div>
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"Newsis Solid Nivaran works like magic. It provides very fast relief for headaches. I always keep the small 5ml bottle in my bag. Great quality Sri Lankan product."</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">D</div>
                        <div><h4 class="text-white text-sm font-medium">Dinithi S.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">Kandy</span></div>
                    </div>
                </div>
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"I love the Gold Facial Scrub! The exfoliation is extremely gentle, and it leaves my skin incredibly soft with a noticeable, healthy glow. It feels like a high-end salon treatment at home."</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">N</div>
                        <div><h4 class="text-white text-sm font-medium">Nisha F.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">Kurunegala</span></div>
                    </div>
                </div>
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"The Hair Styling Powder has completely changed my daily routine. It takes only a tiny amount to get superb volume and matte texture that holds all day. Perfect for hot weather."</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">H</div>
                        <div><h4 class="text-white text-sm font-medium">Harsha R.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">Galle</span></div>
                    </div>
                </div>
                <div class="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
                    <div>
                        <div class="flex text-newsis-accent mb-5">
                            <i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i><i data-lucide="star" class="w-4 h-4 fill-current"></i>
                        </div>
                        <p class="text-gray-300 font-light leading-relaxed mb-8">"I highly recommend their Castor Oil. It's incredibly pure and has significantly improved my hair thickness and scalp hydration. Truly premium quality from a proud Sri Lankan brand."</p>
                    </div>
                    <div class="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                        <div class="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">A</div>
                        <div><h4 class="text-white text-sm font-medium">Anura D.</h4><span class="text-xs text-gray-500 uppercase tracking-widest">Matara</span></div>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <!-- Footer -->
    <footer class="bg-black pt-20 pb-10 border-t border-white/10 relative overflow-hidden">
        <div class="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
                <div>
                    <img src="/assets/Newsis%20Logo%20white.png" alt="Newsis Logo" class="h-8 md:h-10 w-auto object-contain mb-6">
                    <p class="text-gray-500 max-w-sm mb-6">Elevating daily routines with precision-engineered cosmetics for the modern individual.</p>
                    <div class="flex space-x-4">
                        <a href="https://www.facebook.com/newsis.lk" target="_blank" rel="noopener noreferrer" class="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-newsis-accent hover:bg-newsis-accent/10 transition-all duration-300">
                            <svg class="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"></path></svg>
                        </a>
                        <a href="https://www.instagram.com/newsis_/" target="_blank" rel="noopener noreferrer" class="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-newsis-accent hover:bg-newsis-accent/10 transition-all duration-300">
                            <svg class="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"></line></svg>
                        </a>
                        <a href="https://www.tiktok.com/@newsis.lk" target="_blank" rel="noopener noreferrer" class="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-newsis-accent hover:bg-newsis-accent/10 transition-all duration-300">
                            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.04-.1z"/></svg>
                        </a>
                    </div>
                </div>
                <div>
                    <h4 class="text-white font-medium mb-6 tracking-wider uppercase text-xs">Shop</h4>
                    <ul class="space-y-4 text-gray-500 text-sm"><li><a href="#collection" class="hover:text-newsis-accent transition-colors">All Products</a></li></ul>
                </div>
                <div>
                    <h4 class="text-white font-medium mb-6 tracking-wider uppercase text-xs">Support</h4>
                    <ul class="space-y-4 text-gray-500 text-sm">
                        <li><a id="contact-link" class="hover:text-newsis-accent transition-colors cursor-pointer">Contact Us</a></li>
                        <li><a id="faq-link" class="hover:text-newsis-accent transition-colors cursor-pointer">FAQ</a></li>
                        <li><a id="privacy-link" class="hover:text-newsis-accent transition-colors cursor-pointer">Privacy Policy</a></li>
                    </ul>
                </div>
                <div>
                    <h4 class="text-white font-medium mb-6 tracking-wider uppercase text-xs">Contact Info</h4>
                    <ul class="space-y-4 text-gray-500 text-sm">
                        <li>
                            <strong class="text-white font-medium block mb-1">NEWSIS CEYLON HERBAL (PVT)LTD</strong>
                            406/2 A, BATUGODA,<br>KANDY, SRI LANKA
                        </li>
                        <li>Tel : <a href="tel:+94767929085" class="hover:text-newsis-accent transition-colors">+94 76 7929085</a></li>
                        <li>Email : <a href="mailto:info@newsis.lk" class="hover:text-newsis-accent transition-colors">info@newsis.lk</a></li>
                    </ul>
                    <a href="https://wa.me/94767929085" target="_blank" rel="noopener noreferrer" class="gloss-highlight inline-flex items-center justify-center gap-2 mt-8 w-full bg-[#25D366] text-white px-5 py-3.5 rounded-xl hover:bg-[#20b858] transition-all duration-300 shadow-[0_0_15px_rgba(37,211,102,0.3)] hover:shadow-[0_0_25px_rgba(37,211,102,0.5)] hover:-translate-y-1 font-medium tracking-wide text-sm group">
                        <svg class="w-5 h-5 fill-current group-hover:scale-110 transition-transform" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a5.8 5.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>
                        Contact us on WhatsApp
                    </a>
                </div>
            </div>
            <div class="border-t border-white/10 pt-8 flex flex-col md:flex-row justify-between items-center">
                <p class="text-gray-600 text-xs tracking-wider uppercase">&copy; 2026 Newsis Cosmetics. All rights reserved.</p>
            </div>
        </div>
    </footer>

    <!-- Privacy Policy Modal -->
    <div id="privacy-modal" class="fixed inset-0 z-[100] hidden flex items-center justify-center p-4 sm:p-6 opacity-0 transition-all duration-300">
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm modal-backdrop cursor-pointer"></div>
        <div class="relative liquid-glass border border-white/10 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col transform scale-95 transition-all duration-300 modal-box">
            <div class="flex items-center justify-between p-6 border-b border-white/10">
                <h3 class="text-2xl font-serif text-white">Privacy Policy</h3>
                <button class="close-modal text-gray-400 hover:text-white transition-colors bg-white/5 hover:bg-white/10 rounded-full p-2"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <div class="p-6 overflow-y-auto text-gray-300 space-y-6 text-sm leading-relaxed font-light">
                <p class="text-newsis-accent text-xs font-semibold tracking-widest uppercase">Last Updated: July 2, 2026</p>
                <p class="text-base text-gray-200">At Newsis, we respect your privacy. This Privacy Policy explains how we handle information when you visit our website.</p>
                <div><h4 class="text-white font-medium text-base mb-3 font-serif">Information We Collect</h4><ul class="list-disc pl-5 space-y-2"><li>Our website is primarily intended to provide information about our products and company.</li><li>We do not require visitors to create an account or provide personal information to browse our website.</li><li>If you choose to contact us by email or through a contact form, we will receive the information you voluntarily provide.</li></ul></div>
                <div><h4 class="text-white font-medium text-base mb-3 font-serif">How We Use Information</h4><p>Any information you voluntarily provide is used only to respond to your inquiries and provide customer support. We do not sell, rent, or share your personal information for marketing purposes.</p></div>
            </div>
        </div>
    </div>

    <!-- Contact Us Modal -->
    <div id="contact-modal" class="fixed inset-0 z-[100] hidden flex items-center justify-center p-4 sm:p-6 opacity-0 transition-all duration-300">
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm modal-backdrop cursor-pointer"></div>
        <div class="relative liquid-glass border border-white/10 rounded-2xl shadow-2xl w-full max-w-md flex flex-col transform scale-95 transition-all duration-300 modal-box">
            <div class="flex items-center justify-between p-6 border-b border-white/10">
                <h3 class="text-2xl font-serif text-white">Contact Us</h3>
                <button class="close-modal text-gray-400 hover:text-white transition-colors bg-white/5 hover:bg-white/10 rounded-full p-2"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <div class="p-6 text-gray-300 space-y-8 text-sm leading-relaxed font-light">
                <div>
                    <h4 class="text-white font-medium text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="map-pin" class="w-5 h-5 text-newsis-accent"></i>Head Office</h4>
                    <p class="text-gray-400 pl-7 text-base leading-relaxed">NEWSIS CEYLON HERBAL (PVT) LTD<br>406/2 A, BATUGODA,<br>KANDY, SRI LANKA</p>
                </div>
                <div>
                    <h4 class="text-white font-medium text-base mb-3 font-serif">Reach Out Directly</h4>
                    <ul class="space-y-4 text-base text-gray-400">
                        <li class="flex items-center gap-3"><div class="bg-white/5 p-2.5 rounded-xl border border-white/10"><i data-lucide="phone" class="w-5 h-5 text-newsis-accent"></i></div><a href="tel:+94767929085" class="hover:text-white transition-colors">Tel : +94 76 7929085</a></li>
                        <li class="flex items-center gap-3"><div class="bg-white/5 p-2.5 rounded-xl border border-white/10"><i data-lucide="mail" class="w-5 h-5 text-newsis-accent"></i></div><a href="mailto:info@newsis.lk" class="hover:text-white transition-colors">Email : info@newsis.lk</a></li>
                    </ul>
                </div>
            </div>
        </div>
    </div>

    <!-- FAQ Modal -->
    <div id="faq-modal" class="fixed inset-0 z-[100] hidden flex items-center justify-center p-4 sm:p-6 opacity-0 transition-all duration-300">
        <div class="absolute inset-0 bg-black/80 backdrop-blur-sm modal-backdrop cursor-pointer"></div>
        <div class="relative liquid-glass border border-white/10 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col transform scale-95 transition-all duration-300 modal-box">
            <div class="flex items-center justify-between p-6 border-b border-white/10">
                <h3 class="text-2xl font-serif text-white">Frequently Asked Questions (FAQ)</h3>
                <button class="close-modal text-gray-400 hover:text-white transition-colors bg-white/5 hover:bg-white/10 rounded-full p-2"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <div class="p-6 overflow-y-auto text-gray-300 space-y-8 text-sm leading-relaxed font-light">
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>1. What is Newsis?</h4><p class="text-gray-400 pl-6">Newsis is a trusted Sri Lankan brand offering a premium range of personal care and grooming products designed for everyday confidence.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>2. Where are Newsis products manufactured?</h4><p class="text-gray-400 pl-6">Our products are manufactured in Sri Lanka by NEWSIS CEYLON HERBAL (PVT) LTD, located at 406/2 A, Batugoda, Kandy. We are an ISO 22716:2007 GMP Certified and 100% Cruelty-Free company.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>3. Where can I purchase Newsis products?</h4><p class="text-gray-400 pl-6">You can view our complete product lineup on our catalog. For online ordering, product pages feature direct links to purchase through Daraz.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>4. Can I purchase products directly from this website?</h4><p class="text-gray-400 pl-6">Our website serves as a digital catalog. Actual e-commerce transactions are fulfilled via our linked partner store on Daraz.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>5. Are Newsis products suitable for daily use?</h4><p class="text-gray-400 pl-6">Yes, our personal care solutions are thoughtfully formulated for regular use to elevate daily routines.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-3 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>6. What kind of hair care items do you offer?</h4><div class="pl-6"><p class="text-gray-400 mb-2">We offer a diverse range including Hair Massage Tonics (Bayrum, Ice Cool, Uluhal, Rose, Tonico), Styling Products (Hair Wax, Styling Powder), and Shampoos & Oils.</p></div></div>
                <div><h4 class="text-white font-semibold text-base mb-3 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>7. How do I choose the correct facial scrub or shaving product?</h4><div class="pl-6"><p class="text-gray-400 mb-2">We provide Shaving Gels (Earth, Jupiter), Shaving Creams (Mint, Lemon), and Facial Scrubs (Mixed Berry, Gold) for different needs.</p></div></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>8. I experienced an issue with a product or order. What should I do?</h4><p class="text-gray-400 pl-6">Contact our customer support team via email at <a href="mailto:info@newsis.lk" class="text-newsis-accent hover:underline">info@newsis.lk</a>, call us at <a href="tel:+94767929085" class="text-newsis-accent hover:underline">+94 76 7929085</a>, or message us on WhatsApp.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-3 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>9. How can I contact Newsis directly?</h4><div class="pl-6"><p class="text-gray-400 mb-2">Phone: <a href="tel:+94767929085" class="hover:text-newsis-accent transition-colors">+94 76 7929085</a> | Email: <a href="mailto:info@newsis.lk" class="hover:text-newsis-accent transition-colors">info@newsis.lk</a> | Address: NEWSIS CEYLON HERBAL (PVT) LTD, 406/2 A, Batugoda, Kandy, Sri Lanka.</p></div></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>10. Does Newsis collect or share personal information?</h4><p class="text-gray-400 pl-6">No account creation is required. We do not sell, rent, or share personal data with third parties for marketing purposes.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>11. How can I become a distributor?</h4><p class="text-gray-400 pl-6">Please submit your business profile to <a href="mailto:info@newsis.lk" class="text-newsis-accent hover:underline">info@newsis.lk</a> or contact our management line.</p></div>
                <div><h4 class="text-white font-semibold text-base mb-2 font-serif flex items-center gap-2"><i data-lucide="help-circle" class="w-4 h-4 text-newsis-accent"></i>12. How can I stay updated?</h4><p class="text-gray-400 pl-6">Follow us on Facebook (newsis.lk), Instagram (@newsis_), and TikTok (@newsis.lk).</p></div>
            </div>
        </div>
    </div>

    <script>
        lucide.createIcons();

        document.querySelectorAll('.size-selector').forEach(selectElement => {
            selectElement.addEventListener('change', function() {
                const selectedCard = this.closest('.product-card');
                const selectedOption = this.options[this.selectedIndex];
                const price = selectedOption.value;
                const newImgSrc = selectedOption.getAttribute('data-image');
                const darazUrl = selectedOption.getAttribute('data-link');
                const priceDisplay = selectedCard.querySelector('.price-display');
                const productImg = selectedCard.querySelector('.product-img');
                const darazBtn = selectedCard.querySelector('.daraz-btn');
                if (priceDisplay) priceDisplay.style.opacity = '0.3';
                if (productImg && newImgSrc) productImg.style.opacity = '0.5';
                setTimeout(() => {
                    if (price && priceDisplay) priceDisplay.textContent = 'LKR ' + parseFloat(price).toFixed(2);
                    if (newImgSrc && productImg) productImg.src = newImgSrc;
                    if (darazUrl && darazBtn) darazBtn.href = darazUrl;
                    if (priceDisplay) priceDisplay.style.opacity = '1';
                    if (productImg) productImg.style.opacity = '1';
                }, 150);
            });
        });

        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                document.querySelectorAll('.filter-btn').forEach(b => {
                    b.classList.remove('bg-newsis-accent', 'text-newsis-900', 'font-bold');
                    b.classList.add('text-gray-400');
                });
                this.classList.add('bg-newsis-accent', 'text-newsis-900', 'font-bold');
                this.classList.remove('text-gray-400');
                const filterValue = this.getAttribute('data-filter');
                document.querySelectorAll('.product-card').forEach(card => {
                    if (filterValue === 'all' || card.getAttribute('data-category') === filterValue) {
                        card.style.display = 'flex';
                    } else {
                        card.style.display = 'none';
                    }
                });
            });
        });

        const modalControls = [
            { triggerIds: ['privacy-link'], modalId: 'privacy-modal' },
            { triggerIds: ['contact-link', 'nav-contact-link', 'mobile-contact-link'], modalId: 'contact-modal' },
            { triggerIds: ['faq-link'], modalId: 'faq-modal' }
        ];

        modalControls.forEach(({ triggerIds, modalId }) => {
            const modal = document.getElementById(modalId);
            if (!modal) return;
            triggerIds.forEach(id => {
                const targetedTrigger = document.getElementById(id);
                if (targetedTrigger) {
                    targetedTrigger.addEventListener('click', () => openModal(modal));
                }
            });
            modal.querySelectorAll('.close-modal, .modal-backdrop').forEach(closer => {
                closer.addEventListener('click', () => closeModal(modal));
            });
        });

        function openModal(modal) {
            modal.classList.remove('hidden');
            setTimeout(() => {
                modal.classList.add('opacity-100');
                modal.querySelector('.modal-box').classList.remove('scale-95');
                modal.querySelector('.modal-box').classList.add('scale-100');
            }, 10);
            document.body.style.overflow = 'hidden';
        }

        function closeModal(modal) {
            modal.classList.remove('opacity-100');
            modal.querySelector('.modal-box').classList.remove('scale-100');
            modal.querySelector('.modal-box').classList.add('scale-95');
            setTimeout(() => { modal.classList.add('hidden'); }, 300);
            document.body.style.overflow = '';
        }

        const mobileMenuBtn = document.getElementById('mobile-menu-btn');
        const mobileMenu = document.getElementById('mobile-menu');
        if (mobileMenuBtn && mobileMenu) {
            mobileMenuBtn.addEventListener('click', () => { mobileMenu.classList.toggle('hidden'); });
            mobileMenu.querySelectorAll('.mobile-nav-link').forEach(link => {
                link.addEventListener('click', () => mobileMenu.classList.add('hidden'));
            });
        }

        window.addEventListener('scroll', () => {
            const nav = document.getElementById('navbar');
            if (nav) {
                if (window.scrollY > 50) {
                    nav.classList.add('bg-newsis-900/90', 'shadow-2xl', 'border-b', 'border-white/10');
                } else {
                    nav.classList.remove('bg-newsis-900/90', 'shadow-2xl', 'border-b', 'border-white/10');
                }
            }
        });
    </script>
</body>
</html>`);
});

const port = 3000;
console.log(`\n  🧴 Newsis server running on http://localhost:${port}\n`);

serve({
  fetch: app.fetch,
  port,
});
