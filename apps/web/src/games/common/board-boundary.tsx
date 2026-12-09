import { Component, type ReactNode } from "react";
import { Notice } from "@/components/ui/notice.tsx";
import { msg } from "@/i18n/index.ts";

/** Shows a Turkish notice instead of a blank table if a board chunk fails to load or render. */
export class BoardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) {
      return <Notice tone="error">{msg().room.boardFailed}</Notice>;
    }
    return this.props.children;
  }
}
