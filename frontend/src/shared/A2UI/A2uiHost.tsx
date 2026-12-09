import { Component, type ReactNode } from "react";
import { A2uiSurface, type ReactCatalogComponent } from "@a2ui/react/v0_9";
import type {
  ActionPayload,
  MessageProcessor,
  SurfaceModel,
} from "@a2ui/web_core/v0_9";
import type { CatalogRegistry, SurfacePayload } from "./catalogRegistry";
import { createSurfaceUpdate } from "./surfaceUpdate";

type Props = {
  identityKey?: string;
  payload: SurfacePayload;
  registry: CatalogRegistry;
  dataPatches?: Record<string, unknown>;
  onAction: (action: ActionPayload) => Promise<void>;
  fallback: ReactNode;
};

// The host owns processor lifetime and catches errors in custom component renders
// and effects as well as message processing. Domain code supplies the catalog.
export class A2uiHost extends Component<
  Props,
  { surface?: SurfaceModel<ReactCatalogComponent>; failed: boolean }
> {
  state: { surface?: SurfaceModel<ReactCatalogComponent>; failed: boolean } = {
    failed: false,
  };
  private processor?: MessageProcessor<ReactCatalogComponent>;
  private baselinePayload?: SurfacePayload;
  private quarantined = false;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
      console.warn("[A2uiHost] surface render error:", error);
    }
  }
  private getIdentity(props: Props): string {
    return (
      props.identityKey ??
      `${props.payload.surfaceId}:${props.payload.catalogId}`
    );
  }
  componentDidMount() {
    this.load();
  }
  componentDidUpdate(previous: Props) {
    if (
      this.getIdentity(previous) !== this.getIdentity(this.props) ||
      previous.payload.surfaceId !== this.props.payload.surfaceId ||
      previous.payload.catalogId !== this.props.payload.catalogId
    ) {
      this.quarantined = false;
      this.load();
      return;
    }
    if (this.state.failed) {
      if (!this.quarantined && previous.payload !== this.props.payload) {
        this.load();
      }
      return;
    }
    if (
      previous.payload !== this.props.payload &&
      this.processor &&
      this.baselinePayload
    ) {
      this.applyIncrementalUpdate(this.props.payload);
      return;
    }
    if (previous.dataPatches !== this.props.dataPatches && this.state.surface) {
      this.applyDataPatches(this.state.surface);
    }
  }
  componentWillUnmount() {
    this.processor?.dispose();
    this.processor = undefined;
    this.baselinePayload = undefined;
  }
  private applyDataPatches(surface: SurfaceModel<ReactCatalogComponent>) {
    if (!this.props.dataPatches) return;
    for (const [path, value] of Object.entries(this.props.dataPatches)) {
      if (value !== undefined) {
        surface.dataModel.set(path, value);
      }
    }
  }
  private applyIncrementalUpdate(nextPayload: SurfacePayload) {
    if (!this.processor || !this.baselinePayload) return;

    let operations: Record<string, unknown>[];
    let shadowProcessor: MessageProcessor<ReactCatalogComponent> | undefined;
    try {
      const candidateCopy = structuredClone(nextPayload);
      shadowProcessor = this.props.registry.createProcessor(
        candidateCopy,
        async () => {},
      );
      if (!shadowProcessor.getSurfaces().get(nextPayload.surfaceId)) {
        throw new Error("Shadow candidate did not produce a valid surface");
      }
      operations = createSurfaceUpdate(this.baselinePayload, nextPayload);
    } catch {
      // Invalid candidate update leaves the live baseline and DOM intact.
      return;
    } finally {
      shadowProcessor?.dispose();
    }

    try {
      if (operations.length > 0) {
        this.processor.processMessages(structuredClone(operations) as never);
      }
      this.baselinePayload = structuredClone(nextPayload);
      const surface =
        this.processor.getSurfaces().get(nextPayload.surfaceId) ??
        this.state.surface;
      if (surface) {
        this.applyDataPatches(surface);
      }
      if (surface !== this.state.surface) {
        this.setState({ surface });
      }
    } catch (error) {
      // Quarantine failed live application rather than rebuilding over corrupt state.
      if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
        console.warn("[A2uiHost] incremental update error:", error);
      }
      this.quarantined = true;
      this.processor?.dispose();
      this.processor = undefined;
      this.baselinePayload = undefined;
      this.setState({ surface: undefined, failed: true });
    }
  }
  private load() {
    this.processor?.dispose();
    this.processor = undefined;
    this.baselinePayload = undefined;
    try {
      const payloadCopy = structuredClone(this.props.payload);
      this.processor = this.props.registry.createProcessor(
        payloadCopy,
        (action) => this.props.onAction(action),
      );
      this.baselinePayload = structuredClone(this.props.payload);
      const surface = this.processor
        .getSurfaces()
        .get(this.props.payload.surfaceId);
      if (surface) {
        this.applyDataPatches(surface);
      }
      this.setState({
        surface,
        failed: false,
      });
    } catch (error) {
      if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
        console.warn("[A2uiHost] surface load error:", error);
      }
      this.baselinePayload = undefined;
      this.setState({ surface: undefined, failed: true });
    }
  }
  render() {
    if (this.state.failed) return this.props.fallback;
    return this.state.surface ? (
      <A2uiSurface surface={this.state.surface} />
    ) : null;
  }
}
