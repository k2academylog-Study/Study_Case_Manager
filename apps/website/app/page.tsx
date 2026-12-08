import { websiteMetadata } from "@/lib/seo";
export const metadata = websiteMetadata("/");
import { LandingContent } from "@/components/landing-content";
import { publishedHome } from "@/lib/home-store";
export const dynamic = "force-dynamic";
export default async function Home() { return <LandingContent content={await publishedHome()} />; }
