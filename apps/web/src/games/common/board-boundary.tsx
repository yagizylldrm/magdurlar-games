import { Component, type ReactNode } from "react";
import { Notice } from "@/components/ui/notice.tsx";

/** Shows a Turkish notice instead of a blank table if a board chunk fails to load or render. */
export class BoardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) {
      return <Notice tone="error">Oyun masası yüklenemedi. Sayfayı yenileyip tekrar deneyin.</Notice>;
    }
    return this.props.children;
  }
}
