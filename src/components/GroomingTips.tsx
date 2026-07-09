import { useState, useEffect } from 'react';
import { BookOpen, ArrowRight, User, ChevronLeft } from 'lucide-react';
import { setMetaDescription } from '../lib/meta';

const tips = [
  {
    id: 1,
    title: 'The Perfect Shave: A Masterclass',
    excerpt: 'Avoid razor burn and skin irritation by mastering the fundamental rules of shaving. Get the closest shave of your life with Newsis Shaving Gel.',
    category: 'Shaving',
    readTime: '4 min read',
    content: [
      "No matter where you live or what your skin type is, a great shave comes down to preparation. Rushing the process is the primary cause of razor burn, redness, and ingrown hairs. Your skin needs to be properly prepped before the blade ever touches it.",
      "The key to a flawless shave is starting with a clean, softened canvas. Wash your face with warm water to open up the pores and soften the facial hair. This dramatically reduces the resistance against your razor blade, leading to a much smoother glide.",
      "Apply a generous layer of Newsis Shaving Gel. Unlike traditional, heavy foaming creams that obscure your view, a high-quality transparent gel provides a sleek, breathable, and deeply hydrating barrier. It allows the blade to glide effortlessly, minimizing friction and protecting against micro-cuts.",
      "Always shave with the grain first. If you need a closer finish, reapply the gel before gently going across or against the grain. Finish with a splash of cool water to close the pores, followed by a lightweight, non-greasy aftershave to lock in moisture and soothe the skin."
    ]
  },
  {
    id: 2,
    title: 'Maintaining Your Style All Day',
    excerpt: 'Whether you want a textured look or a sharp pompadour, learn how to keep your hair perfectly styled from morning until night.',
    category: 'Styling',
    readTime: '3 min read',
    content: [
      "There is nothing more frustrating than spending time styling your hair in the morning, only to have it fall flat a few hours later. A long-lasting hairstyle isn't just about the product you use; it's about how you apply it.",
      "To lock in your look, you need a reliable styling product that provides formidable hold without feeling crunchy. This is where Styling Partner Wax 04 comes into play. Its advanced formulation is designed specifically to provide a strong, flexible hold that lasts throughout your busy day.",
      "For the best results, always apply the wax to completely dry hair. Any residual dampness from your shower will compromise the hold and dilute the product. Warm a small amount of wax between your palms until it becomes completely clear and pliable, then work it evenly from the roots to the tips.",
      "Focus on building structure at the base of the hair rather than just coating the top. This internal support is what keeps your style standing tall. Keep a comb handy for quick touch-ups if the wind messes with your flow, and your hair will look as good at dinner as it did at breakfast."
    ]
  },
  {
    id: 3,
    title: 'Combating Scalp Dryness and Irritation',
    excerpt: 'Frequent showering and environmental changes can ruin your scalp. Discover how to restore essential moisture and long-term health.',
    category: 'Hair Care',
    readTime: '5 min read',
    content: [
      "A dry, itchy, or flaky scalp is a common problem faced by men worldwide. Environmental changes, hard water, and frequent showering can easily strip the scalp of its natural, protective oils, leading to irritation and discomfort.",
      "A healthy head of hair starts at the roots. Ignoring scalp health can lead to weakened hair follicles and eventually thinning hair. To reverse the damage caused by daily wear and tear, you need to introduce deep, restorative nourishment into your routine.",
      "Integrating Newsis Uluhal Massage Tonic into your regimen is a game-changer. Formulated with potent herbal extracts, it penetrates deep into the scalp to replenish lost moisture, balance oil production, and soothe stressed skin.",
      "Apply the tonic directly to the scalp after a gentle towel-dry. Spend at least two minutes massaging it in using circular motions with your fingertips. This not only ensures maximum absorption of the nutrients but also stimulates blood flow to the hair follicles, promoting stronger, more resilient hair growth."
    ]
  },
  {
    id: 4,
    title: 'The Instant Chill Charge',
    excerpt: 'Start your mornings with an energizing blast. Why an ice-cool scalp treatment is the ultimate wake-up call for your daily routine.',
    category: 'Wellness',
    readTime: '2 min read',
    content: [
      "Sometimes a cup of coffee just isn't enough to kickstart your morning. When you need to shake off the grogginess or recover after an intense gym session, your scalp—which houses thousands of nerve endings—is the perfect target for a full-body refresh.",
      "The Newsis Ice Cool Hair Tonic is engineered precisely for these moments. It delivers a deeply penetrating, frosty sensation that provides immediate, invigorating relief and wakes up your senses instantly.",
      "It is more than just a temporary chill; the tonic actively revitalizes tired hair roots and cuts through excess oil build-up. The result is a profoundly clean, breathable scalp and a burst of energy that leaves you feeling completely refreshed.",
      "Keep a bottle handy for post-workout recovery or as a morning pick-me-up. Just a few drops massaged into the roots will leave you feeling recharged, focused, and ready to tackle the rest of your day."
    ]
  }
];

export default function GroomingTips() {
  const [activeArticle, setActiveArticle] = useState<typeof tips[0] | null>(null);

  useEffect(() => {
    if (activeArticle) {
      document.title = `${activeArticle.title} | Newsis Ceylon`;
      setMetaDescription(activeArticle.excerpt);
    } else {
      document.title = 'Grooming Tips & Advice | Newsis Ceylon';
      setMetaDescription(
        'Expert grooming tips and advice from Newsis — master the perfect shave, hair care, and daily routines with premium Sri Lankan-made products.'
      );
    }
  }, [activeArticle]);

  if (activeArticle) {
    return (
      <div id="tips-view" className="transition-opacity duration-300 pb-32 pt-32 bg-bg min-h-screen">
        <div className="max-w-3xl mx-auto px-6 lg:px-8">
          <button 
            onClick={() => {
              setActiveArticle(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="group flex items-center gap-2 text-text-muted hover:text-accent font-medium mb-12 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 transition-transform group-hover:-translate-x-1" />
            Back to Articles
          </button>
          
          <div className="mb-10">
            <div className="flex flex-wrap items-center gap-4 text-sm text-text-muted mb-6 uppercase tracking-widest font-semibold">
              <span className="bg-accent/10 text-accent px-3 py-1 rounded-full">{activeArticle.category}</span>
              <span className="flex items-center gap-1"><BookOpen className="w-4 h-4" /> {activeArticle.readTime}</span>
              <span className="flex items-center gap-1"><User className="w-4 h-4" /> Newsis Experts</span>
            </div>
            <h1 className="text-4xl md:text-5xl font-serif font-bold text-text leading-tight mb-8">
              {activeArticle.title}
            </h1>
          </div>
          
          <div className="prose prose-lg dark:prose-invert prose-p:text-text-muted prose-p:leading-relaxed prose-p:font-light max-w-none">
            {activeArticle.content.map((paragraph, idx) => (
              <p key={idx} className="mb-6">{paragraph}</p>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id="tips-view" className="transition-opacity duration-300 pb-20">
      {/* Hero Section */}
      <section className="relative min-h-[35vh] pt-32 pb-16 flex items-center justify-center overflow-hidden bg-bg-secondary border-b border-border-subtle">
        <div className="absolute inset-0 z-0">
          <img 
            src="/assets/banners/Tonico Hair Tonic 1.jpg" 
            alt="Grooming Tips Backdrop" 
            className="w-full h-full object-cover opacity-[0.06] dark:opacity-20 scale-105" 
          />
        </div>
        <div className="relative z-10 text-center px-4 max-w-4xl mx-auto">
          <span className="uppercase tracking-[0.4em] text-[10px] sm:text-xs font-semibold text-accent mb-3 block">Expert Advice</span>
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-serif font-bold text-text leading-tight">Tips</h1>
          <p className="mt-6 text-text-muted text-base md:text-lg max-w-2xl mx-auto font-light">
            Master your daily routine with our expert guides, styling techniques, and skincare secrets.
          </p>
        </div>
      </section>

      {/* Articles Grid */}
      <section className="py-20 bg-bg">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            {tips.map((tip) => (
              <button 
                key={tip.id} 
                onClick={() => {
                  setActiveArticle(tip);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="group flex flex-col bg-bg-card rounded-3xl overflow-hidden border border-border shadow-lg hover:shadow-xl transition-all duration-300 text-left h-full"
              >
                <div className="p-8 flex flex-col flex-grow">
                  <div className="flex items-center gap-4 text-xs text-text-muted mb-4 uppercase tracking-widest font-semibold">
                    <span className="text-accent">{tip.category}</span>
                    <span className="flex items-center gap-1"><BookOpen className="w-3 h-3" /> {tip.readTime}</span>
                  </div>
                  <h3 className="text-2xl font-serif font-bold text-text mb-3 group-hover:text-accent transition-colors">
                    {tip.title}
                  </h3>
                  <p className="text-text-muted font-light leading-relaxed mb-6 flex-grow">
                    {tip.excerpt}
                  </p>
                  <div className="flex items-center gap-2 text-accent font-bold uppercase tracking-widest text-sm mt-auto">
                    Read Full Article <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-20 text-center">
            <button className="gloss-highlight inline-flex items-center justify-center px-10 py-5 text-sm font-bold tracking-widest text-bg uppercase transition-all duration-500 bg-accent rounded-full hover:bg-text hover:shadow-[0_0_20px_rgba(255,255,255,0.4)]">
              Load More Tips
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
