import { create } from 'zustand';
import client from '../api/client';
import presetCategories from '../constants/presetCategories';

const useCategoryStore = create((set, get) => ({
  categories: [],
  isLoading: false,
  error: null,

  // Initialize from user data
  setCategories: (categories) => set({ categories }),

  fetchCategories: async () => {
    // Categories are now part of the user object in authStore
    // We can pull them from the backend profile
    set({ isLoading: true, error: null });
    try {
      const { data } = await client.get('/users/profile');
      let userCats = data.data.categories || [];
      // New accounts have no categories yet: seed them with the presets
      if (userCats.length === 0) {
        try {
          const seeded = await client.put('/users/profile', { categories: presetCategories });
          userCats = seeded.data.data.categories || [];
        } catch (seedErr) {
          // Could not save presets on the server — fall back to a local list
          userCats = presetCategories.map((c, i) => ({ ...c, _id: `preset_${i}` }));
        }
      }
      set({ categories: userCats, isLoading: false });
    } catch (err) {
      set({ error: 'Failed to fetch categories', isLoading: false });
    }
  },

  addCategory: async (category) => {
    set({ isLoading: true, error: null });
    try {
      const currentCats = get().categories;
      const updatedCats = [...currentCats, category];
      
      const { data } = await client.put('/users/profile', { categories: updatedCats });
      const newCats = data.data.categories;
      set({ categories: newCats, isLoading: false });
      return { success: true, data: newCats[newCats.length - 1] };
    } catch (err) {
      set({ error: 'Failed to add category', isLoading: false });
      return { success: false, error: err.response?.data?.message || 'Failed to add category' };
    }
  },

  deleteCategory: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const updatedCats = get().categories.filter(c => c._id !== id);
      await client.put('/users/profile', { categories: updatedCats });
      set({ categories: updatedCats, isLoading: false });
      return { success: true };
    } catch (err) {
      set({ error: 'Failed to delete category', isLoading: false });
      return { success: false };
    }
  },

  getExpenseCategories: () => get().categories.filter((c) => c.type === 'expense'),
  getIncomeCategories: () => get().categories.filter((c) => c.type === 'income'),

  clearError: () => set({ error: null }),
}));

export default useCategoryStore;
