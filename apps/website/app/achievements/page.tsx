import { websiteMetadata } from "@/lib/seo";
import { publishedHome } from "@/lib/home-store";
export const metadata = websiteMetadata("/achievements", { title: "Achievements & top scorers", description: "Celebrate K2 Academy learning milestones and explore the support behind student progress." });
import { AchievementsContent } from "@/components/achievements-page";
export default async function Achievements(){ return <AchievementsContent content={await publishedHome()} />; }
