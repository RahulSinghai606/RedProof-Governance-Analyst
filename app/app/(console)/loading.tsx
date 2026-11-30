import { LoadingScreen } from "@/components/brand/Loader";

export default function Loading() {
  return <LoadingScreen title="Loading workspace" detail="Fetching live governance state from Cloud Run" />;
}
