import { create } from "zustand";

/** The folder whose repo commands the review dialog shows, opened from a toast or the launcher */
export const useRepoReviewStore = create<{
  folder: string | null;
  openReview: (folder: string) => void;
  closeReview: () => void;
}>((set) => ({
  folder: null,
  openReview: (folder) => set({ folder }),
  closeReview: () => set({ folder: null }),
}));
