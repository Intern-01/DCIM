import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { ApiError, errorMessage } from "@/shared/api/apiFetch";

import { formLine, getSettings, putSettings, settingsKey } from "./api";
import type { Setting } from "./api";

/**
 * Edits some of the system settings as one form. Only changed keys are sent.
 * A secret is never loaded: typing sets it, `clearSecret` removes it, leaving it alone keeps it.
 */
export function useSettingsGroup(savedMessage: string) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: settingsKey, queryFn: ({ signal }) => getSettings(signal), meta: { silent: true } });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const def = (key: string): Setting | undefined => query.data?.find((s) => s.key === key);
  const value = (key: string): string => draft[key] ?? def(key)?.value ?? "";
  const set = (key: string, next: string) =>
    setDraft((old) => {
      const copy = { ...old };
      const d = def(key);
      // An emptied secret box means "leave it"; an unchanged value is not a change.
      if (d?.kind === "secret" ? next === "" : next === (d?.value ?? "")) delete copy[key];
      else copy[key] = next;
      return copy;
    });
  const clearSecret = (key: string) => setDraft((old) => ({ ...old, [key]: "" }));
  /** "set" = stored, "new" = typed and not saved, "clear" = will be removed on save, "none" = nothing stored. */
  const secretState = (key: string): "set" | "new" | "clear" | "none" => {
    if (draft[key] === "") return "clear";
    if (draft[key] !== undefined) return "new";
    return def(key)?.isSet ? "set" : "none";
  };

  const save = useMutation({
    mutationFn: () => putSettings(draft),
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(settingsKey, saved);
      setDraft({});
      toast.success(savedMessage);
      await queryClient.invalidateQueries({ queryKey: ["settings", "display"] });
    },
    onError: (error) => {
      setFormError(formLine(error, (query.data ?? []).map((s) => s.key)));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });

  return {
    loaded: query.isSuccess,
    loadError: query.isError ? errorMessage(query.error) : null,
    def,
    value,
    set,
    clearSecret,
    secretState,
    error: (key: string) => errors[key]?.[0],
    formError,
    dirty: Object.keys(draft).length > 0,
    revert: () => {
      setDraft({});
      setErrors({});
      setFormError(null);
    },
    save: () => save.mutate(),
    /** Saves and tells whether it worked; what is wrong shows in the form. */
    saveNow: () => save.mutateAsync().then(
      () => true,
      () => false,
    ),
    saving: save.isPending,
  };
}

export type SettingsGroup = ReturnType<typeof useSettingsGroup>;
