import { create } from 'zustand';

interface UiState {
  desktopSidebarCollapsed: boolean;
  setDesktopSidebarCollapsed: (collapsed: boolean) => void;
  toggleDesktopSidebar: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  desktopSidebarCollapsed: false,
  setDesktopSidebarCollapsed: (desktopSidebarCollapsed) =>
    set({ desktopSidebarCollapsed }),
  toggleDesktopSidebar: () =>
    set((s) => ({ desktopSidebarCollapsed: !s.desktopSidebarCollapsed })),
}));
