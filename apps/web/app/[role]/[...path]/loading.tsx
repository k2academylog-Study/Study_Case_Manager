import { SkeletonLoader } from "@/components/motion";

export default function Loading() {
  return (
    <main style={{ padding: 24, maxWidth: 1200, margin: "auto" }} aria-label="Loading academic workspace">
      <SkeletonLoader variant="dashboard" label="Loading academic workspace" />
    </main>
  );
}
