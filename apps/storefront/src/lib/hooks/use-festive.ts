import { useLoaderData } from "@tanstack/react-router"

/** Decided once in the root loader so the server and browser always agree. */
export const useFestive = () => useLoaderData({ from: "__root__" })?.festive ?? null
