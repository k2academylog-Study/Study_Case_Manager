import Link from "next/link";
import { PhotoHero } from "@/components/photography";
export default function NotFound() {
  return <PhotoHero eyebrow="404 / PAGE NOT FOUND" title="Let’s find your way back." description="This page is unavailable. Explore the academy or find a programme that interests you." image="books"><Link className="button red" href="/">Back to home</Link></PhotoHero>;
}
