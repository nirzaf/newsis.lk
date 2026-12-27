import Offers from "@/components/centre-offers"
import { Heart } from "@/components/saved"
import ProductActions from "@/components/product-actions"
import { ImageGalleryEnhanced } from "@/components/ui/image-gallery-enhanced"
import { ProductAccordions } from "@/components/product/product-accordions"
import { RelatedProducts } from "@/components/product/related-products"
import { useLoaderData, useLocation, useSearch } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { relatedProductsOptions } from "@/lib/hooks/use-products"
import { tipsForProduct } from "@/lib/content/tips"
import { department } from "@/lib/utils/catalog"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { useState, useMemo, useCallback } from "react"
import { HttpTypes } from "@medusajs/types"
import { Share } from "@medusajs/icons"
import { formatPrice } from "@/lib/utils/price"
import { getRegionPolicies } from "@/lib/utils/store-policies"

/**
 * Enhanced Product Page
 *
 * Features:
 * - High-res image gallery with zoom
 * - Image rollover on thumbnails
 * - Variant selection (size, color swatches)
 * - Product information accordions
 * - Related products carousel
 * - Add to cart with Quick Buy option
 */
const ProductDetails = () => {
  const { product, region } = useLoaderData({
    from: "/$countryCode/products/$handle",
  })
  const { variant: initialVariantId } = useSearch({
    from: "/$countryCode/products/$handle",
  })

  const policies = getRegionPolicies(region)
  const location = useLocation()
  const countryCode = getCountryCodeFromPath(location.pathname) || "lk"

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState(false)

  const handleVariantChange = useCallback((_variant: HttpTypes.StoreProductVariant | undefined) => {
    // Variant tracking available for future use
  }, [])

  const handleOptionsChange = useCallback((options: Record<string, string | undefined>) => {
    // Filter out undefined values
    const definedOptions = Object.entries(options).reduce((acc, [key, value]) => {
      if (value !== undefined) {
        acc[key] = value
      }
      return acc
    }, {} as Record<string, string>)
    setSelectedOptions(definedOptions)
  }, [])

  const handleShare = useCallback(() => {
    const url = window.location.href
    navigator.clipboard.writeText(url)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(() => {
        // Fallback: create a temporary input to copy
        const input = document.createElement("input")
        input.value = url
        input.style.position = "fixed"
        input.style.opacity = "0"
        document.body.appendChild(input)
        input.select()
        document.execCommand("copy")
        document.body.removeChild(input)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
  }, [])

  const { data: relatedProducts = [] } = useQuery(relatedProductsOptions({ product, region_id: region.id }))
  const category = product.categories?.[0]
  const tips = tipsForProduct(product.handle || "")

  // Reorder images based on selected color option
  // Images linked to variants with the selected color appear first
  const displayImages = useMemo(() => {
    const allImages = product.images || []

    // Find the color option
    const sizeOption = product.options?.find(
      (opt: HttpTypes.StoreProductOption) => opt.title.toLowerCase() === "size"
    )

    if (!sizeOption) {
      return allImages
    }

    const selectedSizeValue = selectedOptions[sizeOption.id]

    if (!selectedSizeValue) {
      return allImages
    }

    // Find variants that match the selected color
    const matchingVariants = product.variants?.filter((variant: HttpTypes.StoreProductVariant) => {
      return variant.options?.some(
        (opt: HttpTypes.StoreProductOptionValue) => opt.option_id === sizeOption.id && opt.value === selectedSizeValue
      )
    }) || []

    // Get all image IDs from matching variants
    const variantImageIds = new Set(
      matchingVariants.flatMap((v: HttpTypes.StoreProductVariant) => v.images?.map((img: HttpTypes.StoreProductImage) => img.id) || [])
    )

    const variantImages = allImages.filter((img: HttpTypes.StoreProductImage) => variantImageIds.has(img.id))
    const otherImages = allImages.filter((img: HttpTypes.StoreProductImage) => !variantImageIds.has(img.id))

    return [...variantImages, ...otherImages]
  }, [product.images, product.options, product.variants, selectedOptions])

  return (
    <>
      <div className="shop-width product-page pb-12">
        <nav className="crumbs" aria-label="Breadcrumb">
          <a href={"/" + countryCode}>Home</a><span>/</span>
          <a href={"/" + countryCode + "/store"}>All products</a><span>/</span>
          {category && <><a href={"/" + countryCode + "/categories/" + category.handle}>{department(category.name)}</a><span>/</span></>}
          <span aria-current="page">{product.title}</span>
        </nav>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-16">
          {/* Left: Image gallery with zoom */}
          <div className="product-images">
            <ImageGalleryEnhanced images={displayImages} title={product.title} />
          </div>

          {/* Right: Product info + variant selection */}
          <div className="flex flex-col">
            <div className="sticky top-32 self-start w-full">
              {/* Product name - bigger at the top */}
              <h1 className="text-4xl md:text-5xl font-display font-semibold text-neutral-900 mb-6 tracking-tight">
                {product.title} <Heart item={{handle:product.handle || "",title:product.title,thumbnail:product.thumbnail}}/>
              </h1>

            {/* Variant selection & Add to Cart - contains price */}
            <div className="mb-8">
              <ProductActions
                product={product}
                region={region}
                initialVariantId={initialVariantId}
                onVariantChange={handleVariantChange}
                onOptionsChange={handleOptionsChange}
              />
            </div>

              {/* Description below the actions */}
              {product.description && (
                <div className="mb-8 pb-8 border-b border-neutral-200">
                  <p className="text-neutral-700 leading-relaxed text-base">
                    {product.description}
                  </p>
                </div>
              )}

              {/* Product Information Accordions */}
              <ProductAccordions items={[
                ["benefits","Benefits"], ["howToUse","How to use"], ["marketingDetails","More about this product"]
              ].flatMap(([id,title])=>{
                const value=product.metadata?.[id]
                if(!value)return []
                return [{id,title,content:Array.isArray(value)?<ul className="list-disc pl-5">{value.map((v,i)=><li key={i}>{String(v)}</li>)}</ul>:<p className="whitespace-pre-line">{String(value)}</p>}]
              })} />

              {tips.length > 0 && <p className="mt-6 text-sm text-neutral-700">Grooming tips:{" "}
                {tips.map((tip, index) => <span key={tip.id}>{index > 0 && ", "}
                  <a className="underline underline-offset-4" href={"/" + countryCode + "/blog#" + tip.slug}>{tip.title}</a></span>)}
              </p>}

              {/* Share Product */}
              <button
                onClick={handleShare}
                className="mt-6 flex items-center gap-2 text-sm font-medium text-neutral-900 hover:text-neutral-600 transition-colors"
              >
                <Share className="w-4 h-4" />
                {copied ? "Link copied!" : "Share Product"}
              </button>
            </div>
          </div>
        </div>

        <Offers location="product" productId={product.id} categoryIds={product.categories?.map((item: { id: string }) => item.id)} />
        {policies && (
          <div className="mt-16 grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
            <div className="bg-neutral-50 p-8 rounded-lg">
              <h3 className="text-lg font-semibold text-neutral-900 mb-3">
                {policies.shippingRate === 0 ? "Free Shipping" : "Shipping"}
              </h3>
              <p className="text-sm text-neutral-700 leading-relaxed">
                {policies.shippingRate === 0
                  ? "Enjoy free standard shipping on all orders."
                  : `Standard shipping is ${formatPrice({ amount: policies.shippingRate, currency_code: region.currency_code })} per order.`}{" "}
                Orders ship within {policies.handlingDays.min}-{policies.handlingDays.max} business days and arrive in{" "}
                {policies.transitDays.min}-{policies.transitDays.max} business days.
              </p>
            </div>
            <div className="bg-neutral-50 p-8 rounded-lg">
              <h3 className="text-lg font-semibold text-neutral-900 mb-3">Hassle-Free Returns</h3>
              <p className="text-sm text-neutral-700 leading-relaxed">
                Not completely satisfied? Return your items within {policies.returnWindowDays} days for a full refund.
                {policies.freeReturns ? " Free return shipping included." : ""}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <RelatedProducts products={relatedProducts} countryCode={countryCode} />
      )}
    </>
  )
}

export default ProductDetails
