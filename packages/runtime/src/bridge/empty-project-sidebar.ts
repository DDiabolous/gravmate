interface SidebarItem {
  id: string;
  type: string;
  title?: string;
  label?: string;
  groupId?: string;
  count?: number;
  isCollapsed?: boolean;
  isIndented?: boolean;
}

interface NativeHeader {
  props?: {
    projectId?: string;
    onClick?: () => void;
  };
}

interface SidebarProps {
  surface?: string;
  subtitleContext?: { groupBy?: string };
  items: SidebarItem[];
  customHeaderRenderer?: (item: SidebarItem) => NativeHeader | undefined;
  onToggleSectionHeader?: unknown;
}

type SidebarComponent = (props: SidebarProps, context?: unknown) => unknown;

interface Virtualizer {
  getVirtualItems(): unknown[];
  options: { onChange?: (instance: Virtualizer, sync: boolean) => void };
}

interface Hook {
  memoizedState?: unknown;
  next?: Hook;
}

interface Fiber {
  tag?: number;
  return: Fiber | null;
  alternate?: Fiber | null;
  type?: SidebarComponent;
  elementType?: SidebarComponent;
  stateNode?: { current?: Fiber };
  memoizedProps?: SidebarProps;
  memoizedState?: Hook;
}

interface Provider<T> {
  getState(): T | undefined;
  onDidChange?(listener: () => void): { dispose(): void };
}

interface ProjectEntry {
  isPlaceholder?: boolean;
  project: {
    id: string;
    name: string;
    archived?: boolean;
    coordinator?: unknown;
    sidecar?: unknown;
  };
}

interface Summary {
  annotations?: { archived?: boolean };
  trajectoryMetadata?: { projectId?: string };
}

interface SidebarStore {
  getState(): {
    trajectorySummaries?: {
      hasLoadedInitialSummaries?: boolean;
      summaries?: Record<string, Summary>;
      externalSummaries?: Record<string, Summary>;
    };
  };
  subscribe(listener: () => void): () => void;
}

interface ProviderValue {
  core?: {
    projectManagementService?: {
      projectsStateProvider?: Provider<ProjectEntry[]>;
      projectListStateProvider?: Provider<{ projectIds?: string[] }>;
    };
  };
  store?: SidebarStore;
}

// Serialized into Electron's main world. Keep runtime dependencies inside the function.
export function installEmptyProjectSidebar(
  getFiber: (element: Element) => Fiber | null,
  getProviders: (element: Element) => ProviderValue[],
): void {
  const listSelector = '[data-testid="conversation-list-sidebar"]';
  let list: Element | null = null;
  let disconnect: (() => void) | undefined;
  let frame = 0;

  function findSidebarFiber(element: Element) {
    let fiber = getFiber(element);
    let root = fiber;
    while (root?.return) root = root.return;
    if (root?.stateNode?.current && root !== root.stateNode.current) fiber = fiber?.alternate ?? null;
    for (let node = fiber; node; node = node.return) {
      const props = node.memoizedProps;
      if (node.tag === 0 && typeof node.elementType === 'function' && props?.surface === 'sidebar' &&
          Array.isArray(props.items) && typeof props.customHeaderRenderer === 'function' &&
          typeof props.onToggleSectionHeader === 'function') return node;
    }
    return undefined;
  }

  function findVirtualizer(fiber: Fiber) {
    for (let hook = fiber.memoizedState; hook; hook = hook.next) {
      const value = hook.memoizedState as Virtualizer | undefined;
      if (typeof value?.getVirtualItems === 'function' && typeof value?.options?.onChange === 'function') return value;
    }
    return undefined;
  }

  function connect(element: Element) {
    const fiber = findSidebarFiber(element);
    const native = fiber?.elementType;
    const virtualizer = fiber && findVirtualizer(fiber);
    if (!fiber || !native || !virtualizer) return;

    const values = getProviders(element);
    const management = values.find(value => value?.core?.projectManagementService)?.core?.projectManagementService;
    const store = values.find(value => typeof value?.store?.subscribe === 'function')?.store;
    if (!management?.projectsStateProvider || !management.projectListStateProvider || !store) return;

    const projects = management.projectsStateProvider;
    const projectList = management.projectListStateProvider;
    const expanded = new Set<string>();
    let previousSummaries: ReturnType<SidebarStore['getState']>['trajectorySummaries'];
    let projectsWithConversations = new Set<string | undefined>();
    let previousItems: SidebarItem[] | undefined;
    let previousSignature = '';
    let renderedItems: SidebarItem[] = [];
    let active = true;
    let redrawFrame = 0;

    function requestRender() {
      if (!active || redrawFrame) return;
      redrawFrame = requestAnimationFrame(() => {
        redrawFrame = 0;
        if (element.isConnected) virtualizer?.options.onChange?.(virtualizer, false);
      });
    }

    function includeEmptyProjects(props: SidebarProps, state: ReturnType<SidebarStore['getState']>): SidebarProps {
      const main = props.items.findIndex(item => item.id === 'main-section-header');
      const section = props.items[main];
      const summaries = state.trajectorySummaries;
      if (props.subtitleContext?.groupBy !== 'project' || !summaries?.hasLoadedInitialSummaries ||
          !section || section.isCollapsed || (section.title !== 'Projects' && section.title !== 'Workspaces')) return props;

      if (summaries !== previousSummaries) {
        previousSummaries = summaries;
        projectsWithConversations = new Set(
          [...Object.values(summaries.summaries ?? {}), ...Object.values(summaries.externalSummaries ?? {})]
            .filter(summary => !summary?.annotations?.archived)
            .map(summary => summary?.trajectoryMetadata?.projectId),
        );
      }
      const byId = new Map(projects.getState()?.map(entry => [entry.project.id, entry]));
      const shown = new Set(props.items.filter(item => item.type === 'header').map(item => item.id));
      const added: SidebarItem[] = [];
      for (const id of new Set(projectList.getState()?.projectIds ?? [])) {
        const entry = byId.get(id);
        const project = entry?.project;
        const headerId = 'header-' + id;
        if (id === 'outside-of-project' || !project?.name || entry?.isPlaceholder ||
            project.archived || project.coordinator || project.sidecar ||
            projectsWithConversations.has(id) || shown.has(headerId)) continue;

        const isCollapsed = !expanded.has(id);
        added.push({ type: 'header', id: headerId, label: project.name, count: 0, isCollapsed });
        if (!isCollapsed) {
          added.push({
            type: 'empty-placeholder', id: 'empty-placeholder-' + id,
            groupId: id, label: 'No conversations yet', isIndented: true,
          });
        }
      }
      if (!added.length) return props;

      const signature = JSON.stringify(added);
      if (props.items !== previousItems || signature !== previousSignature) {
        // Insert in the Projects section before the next native section and its spacer.
        const nextSection = props.items.findIndex((item, index) => index > main && item.type === 'section-header');
        let end = nextSection < 0 ? props.items.length : nextSection;
        while (end > main + 1 && props.items[end - 1]?.type === 'spacer') end--;
        renderedItems = [
          ...props.items.slice(0, end).filter(item => item.id !== 'empty-placeholder-main-section-header'),
          ...added,
          ...props.items.slice(end),
        ];
        previousItems = props.items;
        previousSignature = signature;
      }

      const supplementalHeaders = new Set(added.filter(item => item.type === 'header').map(item => item.id));
      return {
        ...props,
        items: renderedItems,
        customHeaderRenderer(item) {
          const nativeHeader = props.customHeaderRenderer?.(item);
          const nativeProps = nativeHeader?.props;
          if (!supplementalHeaders.has(item.id) || !nativeProps?.projectId) return nativeHeader;
          const id = nativeProps.projectId;
          return {
            ...nativeHeader,
            props: {
              ...nativeProps,
              onClick() {
                if (expanded.has(id)) expanded.delete(id);
                else expanded.add(id);
                requestRender();
              },
            },
          };
        },
      };
    }

    // Keep React's element identity and hooks. Adapt only the inputs to this sidebar instance.
    const renderSidebar: SidebarComponent = (props, context) => {
      let nextProps = props;
      if (active) {
        try {
          nextProps = includeEmptyProjects(props, store.getState());
        } catch {
          // A version with a different sidebar shape still renders its original list.
        }
      }
      return native(nextProps, context);
    };
    fiber.type = renderSidebar;
    if (fiber.alternate) fiber.alternate.type = renderSidebar;

    const projectChanges = projects.onDidChange?.(requestRender);
    const listChanges = projectList.onDidChange?.(requestRender);
    let state = store.getState().trajectorySummaries;
    const unsubscribe = store.subscribe(() => {
      const next = store.getState().trajectorySummaries;
      if (next === state) return;
      state = next;
      requestRender();
    });
    requestRender();

    return () => {
      active = false;
      cancelAnimationFrame(redrawFrame);
      projectChanges?.dispose();
      listChanges?.dispose();
      unsubscribe();
      if (fiber.type === renderSidebar) fiber.type = native;
      if (fiber.alternate?.type === renderSidebar) fiber.alternate.type = native;
    };
  }

  function sync() {
    frame = 0;
    const next = document.querySelector(listSelector);
    if (list === next && disconnect) return;
    disconnect?.();
    list = next;
    disconnect = next ? connect(next) : undefined;
  }

  new MutationObserver(() => {
    if (list?.isConnected && disconnect) return;
    if (!frame) frame = requestAnimationFrame(sync);
  }).observe(document.body, { childList: true, subtree: true });
  sync();
}
