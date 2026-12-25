import { Text, View, ScrollView, Modal, Pressable, TouchableOpacity, useWindowDimensions, StyleSheet } from 'react-native';
import { useState, useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, fonts, fontSizes, borderWidths } from '../../lib/theme/tokens';
import { MODAL } from '../../lib/constants/layout';
import { useRoutine, useRoutineExercises, useUpdateRoutine, useAddExerciseToRoutine, useRemoveExerciseFromRoutine, useDeleteRoutine, useDuplicateRoutine, useUpdateRoutineExerciseOrder, useReplaceRoutineExercise } from '../../lib/hooks/useRoutines';
import { useExercises, useLastWorkoutPerExercise } from '../../lib/hooks/useExercises';
import { useCreateSession, useAddExerciseToSession, useLastSessionForRoutine, useDuplicateSessionData } from '../../lib/hooks/useSessions';
import { useCreateSet } from '../../lib/hooks/useSets';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Screen } from '../../components/ui/Screen';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { ExercisePicker } from '../../components/ExercisePicker';
import { EmptyState } from '../../components/ui/EmptyState';
import { QueryState } from '../../components/ui/QueryState';
import { haptics } from '../../lib/utils/haptics';
import { useSettings } from '../../lib/utils/settings';
import { useProgressionRules, useProgressionSuggestions, useSetProgressionRule } from '../../lib/hooks/useProgression';
import { ProgressionRuleModal } from '../../components/ProgressionRuleModal';
import { formatProgressionSuggestion } from '../../components/ProgressionSuggestion';
import type { ProgressionRuleInput } from '../../lib/progression/engine';
import { resolveUnit, formatWeight } from '../../lib/utils/weight-unit';
import { getExerciseName } from '../../lib/utils/exercise-names';
import { DEFAULT_TARGET_SETS, DEFAULT_TARGET_REPS, formatSetsRepsLabel } from '../../lib/constants/routine-defaults';
import { summarizeSets } from '../../lib/utils/session-summary';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useConfirmDialog } from '../../lib/hooks/useConfirmDialog';

// The OS starts reporting the accessibility text sizes around 1.3. Below it the
// two header pills keep their labels; at or above it they render icon-only (the
// icon is already there, and the pill keeps its accessibilityLabel) so two
// labelled pills cannot squeeze the screen title — which truncates by design —
// to nothing. This mirrors what the platform does with toolbar items at
// accessibility sizes.
const HEADER_ACTION_LABEL_MAX_FONT_SCALE = 1.3;

export default function RoutineDetailScreen() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const showHeaderActionLabels = fontScale < HEADER_ACTION_LABEL_MAX_FONT_SCALE;
  const routineId = parseInt(id, 10);

  if (isNaN(routineId)) {
    return (
      <Screen>
        {/* Static title: the body's header uses the routine name, which does not
            exist for an invalid id. The branch keeps its way back. */}
        <ScreenHeader title={t('routine.detail.title')} onBack={() => router.back()} divider />
        <View style={{ flex: 1, backgroundColor: colors.bg.primary, padding: spacing.md }}>
          <EmptyState title={t('common.error')} message={t('common.invalidId')} />
        </View>
      </Screen>
    );
  }

  const { data: routines, isLoading: routineLoading, isError: routineError, refetch: refetchRoutine } = useRoutine(routineId);
  const { data: routineExercises, isLoading: exercisesLoading, isError: exercisesError, refetch: refetchExercises } = useRoutineExercises(routineId);
  const { data: allExercises, isLoading: allExercisesLoading, isError: allExercisesError, refetch: refetchAllExercises } = useExercises();
  const lastWorkout = useLastWorkoutPerExercise(routineExercises?.map((re) => re.exerciseId) ?? []);
  const updateRoutine = useUpdateRoutine();
  const addExerciseToRoutine = useAddExerciseToRoutine();
  const removeExerciseFromRoutine = useRemoveExerciseFromRoutine();
  const deleteRoutine = useDeleteRoutine();
  const duplicateRoutine = useDuplicateRoutine();
  const updateOrder = useUpdateRoutineExerciseOrder();
  const createSession = useCreateSession();
  const addExerciseToSession = useAddExerciseToSession();
  const createSet = useCreateSet();
  const { data: lastSession } = useLastSessionForRoutine(routineId);
  const duplicateSessionData = useDuplicateSessionData();
  const { data: progressionRules } = useProgressionRules();
  const progressionExerciseIds = useMemo(
    () => routineExercises?.map((re) => re.exerciseId) ?? [],
    [routineExercises]
  );
  const { data: progressionSuggestions } = useProgressionSuggestions(progressionExerciseIds);
  const setProgressionRule = useSetProgressionRule();
  const settings = useSettings();
  const settingsUnit = settings.data.weightUnit;

  const routine = routines?.[0];

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  // selectedMuscle holds a MUSCLE_FILTERS key, not a label: ExercisePicker
  // compares it against `m.key` and against the literal 'all'. Translated text
  // here silently disables the muscle filter.
  const [pickerState, setPickerState] = useState({ search: '', selectedMuscle: 'all', selectedIds: [] as number[] });
  const [showStartModal, setShowStartModal] = useState(false);
  const [progressionExerciseId, setProgressionExerciseId] = useState<number | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const replaceExercise = useReplaceRoutineExercise();
  const { dialog, showAlert, showConfirm } = useConfirmDialog();

  const routineExercisesWithDetails = useMemo(() => {
    if (!routineExercises) return [];
    const exerciseMap = new Map(allExercises?.map((e) => [e.id, e]) ?? []);
    return routineExercises
      .map((re) => ({ ...re, exercise: exerciseMap.get(re.exerciseId) }))
      .sort((a, b) => a.order - b.order);
  }, [routineExercises, allExercises]);

  const progressionModalExercise =
    progressionExerciseId === null
      ? undefined
      : routineExercisesWithDetails.find((re) => re.exerciseId === progressionExerciseId);
  const progressionRuleRow =
    progressionExerciseId === null
      ? undefined
      : progressionRules?.find((row) => row.exerciseId === progressionExerciseId);
  const progressionModalRule = progressionRuleRow
    ? {
        repMin: progressionRuleRow.repMin,
        repMax: progressionRuleRow.repMax,
        increment: progressionRuleRow.increment,
        deloadAfter: progressionRuleRow.deloadAfter ?? 3,
        deloadPercent: progressionRuleRow.deloadPercent ?? 10,
      }
    : null;

  const handleSaveProgressionRule = async (rule: ProgressionRuleInput | null) => {
    if (progressionExerciseId === null) return;
    try {
      await haptics.press();
      await setProgressionRule.mutateAsync({ exerciseId: progressionExerciseId, rule });
      setProgressionExerciseId(null);
    } catch {
      await haptics.error();
      showAlert(t('common.error'), t('progression.saveFailed'));
    }
  };

  const handleStartEdit = () => {
    if (routine) {
      setEditName(routine.name);
      setEditDescription(routine.description ?? '');
      setIsEditing(true);
    }
  };

  const handleSaveEdit = async () => {
    if (!editName.trim()) {
      showAlert(t('common.error'), t('routine.detail.nameRequired'));
      return;
    }
    try {
      await updateRoutine.mutateAsync({
        id: routineId,
        data: { name: editName.trim(), description: editDescription.trim() || undefined },
      });
      setIsEditing(false);
    } catch {
      showAlert(t('common.error'), t('routine.detail.updateFailed'));
    }
  };

  const handleAddExercise = async (exercise: { id: number }) => {
    try {
      await addExerciseToRoutine.mutateAsync({
        routineId,
        exerciseId: exercise.id,
        order: routineExercisesWithDetails.length + 1,
        targetSets: DEFAULT_TARGET_SETS,
        targetReps: DEFAULT_TARGET_REPS,
      });
      setShowPicker(false);
    } catch {
      showAlert(t('common.error'), t('routine.detail.addExerciseFailed'));
    }
  };

  const handleMultiAddExercises = async (exercises: { id: number }[]) => {
    try {
      for (let i = 0; i < exercises.length; i++) {
        await addExerciseToRoutine.mutateAsync({
          routineId,
          exerciseId: exercises[i].id,
          order: routineExercisesWithDetails.length + i + 1,
          targetSets: DEFAULT_TARGET_SETS,
          targetReps: DEFAULT_TARGET_REPS,
        });
      }
      setShowPicker(false);
    } catch {
      showAlert(t('common.error'), t('routine.detail.addExercisesFailed'));
    }
  };

  const handleDragHandleTap = async (index: number) => {
    if (dragIndex === null) {
      setDragIndex(index);
    } else if (dragIndex === index) {
      setDragIndex(null);
    } else {
      // Swap and persist
      const target = routineExercisesWithDetails[index];
      const source = routineExercisesWithDetails[dragIndex];
      if (!target || !source) return;
      
      try {
        await updateOrder.mutateAsync({ id: target.id, order: dragIndex + 1 });
        await updateOrder.mutateAsync({ id: source.id, order: index + 1 });
      } catch {
        showAlert(t('common.error'), t('routine.detail.reorderFailed'));
      }
      setDragIndex(null);
    }
  };

  const handleReplaceExercise = async (exercise: { id: number }) => {
    if (replaceIndex === null) return;
    const target = routineExercisesWithDetails[replaceIndex];
    if (!target) return;
    
    try {
      await replaceExercise.mutateAsync({ id: target.id, exerciseId: exercise.id });
    } catch {
      showAlert(t('common.error'), t('routine.detail.replaceFailed'));
    }
    setReplaceIndex(null);
    setShowPicker(false);
  };

  const handleRemoveExercise = async (routineExerciseId: number) => {
    showConfirm(
      t('routine.detail.removeExerciseTitle'),
      t('routine.detail.removeExerciseMessage'),
      async () => {
        try {
          await haptics.warning();
          await removeExerciseFromRoutine.mutateAsync(routineExerciseId);
          setDragIndex(null);
        } catch {
          await haptics.error();
          showAlert(t('common.error'), t('routine.detail.removeExerciseFailed'));
        }
      },
      { confirmLabel: t('routine.detail.remove'), destructive: true }
    );
  };

  const handleDeleteRoutine = async () => {
    showConfirm(
      t('routine.detail.deleteRoutineTitle'),
      t('routine.detail.deleteRoutineMessage'),
      async () => {
        try {
          await haptics.warning();
          await deleteRoutine.mutateAsync(routineId);
          router.back();
        } catch {
          await haptics.error();
          showAlert(t('common.error'), t('routine.detail.deleteRoutineFailed'));
        }
      },
      { confirmLabel: t('common.delete'), destructive: true }
    );
  };

  const handleDuplicateRoutine = async () => {
    if (!routine) return;
    try {
      await haptics.press();
      const newId = await duplicateRoutine.mutateAsync({
        id: routineId,
        name: t('routine.detail.duplicateName', { name: routine.name }),
      });
      if (newId !== null) {
        router.push(`/routine/${newId}`);
      }
    } catch {
      await haptics.error();
      showAlert(t('common.error'), t('routine.detail.duplicateFailed'));
    }
  };

  const handleStartSession = async (continueFromLast: boolean = false) => {
    try {
      await haptics.success();
      const session = await createSession.mutateAsync({ routineId });

      if (continueFromLast && lastSession) {
        await duplicateSessionData.mutateAsync({
          sourceSessionId: lastSession.id,
          targetSessionId: session[0].id,
        });
      } else {
        for (const re of routineExercisesWithDetails) {
          const se = await addExerciseToSession.mutateAsync({
            sessionId: session[0].id,
            exerciseId: re.exerciseId,
            order: re.order,
          });
          // Materialize the planned set template (empty sets guide the user)
          const sessionExerciseId = se[0].id;
          const plannedSets = re.targetSets ?? DEFAULT_TARGET_SETS;
          // Create all sets for this exercise in parallel (fan-out, not a batch insert)
          const setPromises = [];
          for (let i = 1; i <= plannedSets; i++) {
            setPromises.push(
              createSet.mutateAsync({
                sessionExerciseId,
                setNumber: i,
              })
            );
          }
          await Promise.all(setPromises);
        }
      }

      router.push(`/session/${session[0].id}`);
    } catch {
      await haptics.error();
      showAlert(t('common.error'), t('routine.detail.startSessionFailed'));
    }
  };

  const handleStartPress = () => {
    if (lastSession) {
      setShowStartModal(true);
    } else {
      handleStartSession(false);
    }
  };

  if (routineLoading || exercisesLoading || allExercisesLoading || routineError || exercisesError || allExercisesError || !routine) {
    return (
      <Screen>
        {/* Static title: the body's header uses the routine name, absent while
            loading / on failure / on not-found. No bottom action bar here, so
            the default edges clear both insets (the body passes ['top'] only
            because its fixed bottom bar clears its own). */}
        <ScreenHeader title={t('routine.detail.title')} onBack={() => router.back()} divider />
        <QueryState
          queries={[
            { isLoading: routineLoading, isError: routineError, refetch: refetchRoutine },
            { isLoading: exercisesLoading, isError: exercisesError, refetch: refetchExercises },
            { isLoading: allExercisesLoading, isError: allExercisesError, refetch: refetchAllExercises },
          ]}
          loadingMessage={t('routine.detail.loading')}
          empty
          emptyTitle={t('routine.detail.notFound')}
        >
          {null}
        </QueryState>
      </Screen>
    );
  }

  return (
    <>
    <Screen edges={['top']}>
      <ScreenHeader
        title={routine.name}
        onBack={() => router.back()}
        divider
        right={
          isEditing ? undefined : (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Pressable
                onPress={handleStartEdit}
                accessibilityRole="button"
                accessibilityLabel={t('common.edit')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.accent.primary, paddingHorizontal: showHeaderActionLabels ? spacing.md : spacing.sm, paddingVertical: spacing.sm, borderRadius: borderRadius.full }}
              >
                <Ionicons name="create-outline" size={16} color={colors.text.onAccent} />
                {showHeaderActionLabels && (
                  <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.bodyMedium, color: colors.text.onAccent }}>{t('common.edit')}</Text>
                )}
              </Pressable>
              <Pressable
                onPress={handleDuplicateRoutine}
                accessibilityRole="button"
                accessibilityLabel={t('routine.detail.duplicate')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.accent.primary, paddingHorizontal: showHeaderActionLabels ? spacing.md : spacing.sm, paddingVertical: spacing.sm, borderRadius: borderRadius.full }}
              >
                <Ionicons name="copy-outline" size={16} color={colors.text.onAccent} />
                {showHeaderActionLabels && (
                  <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.bodyMedium, color: colors.text.onAccent }}>{t('routine.detail.duplicate')}</Text>
                )}
              </Pressable>
              <Pressable
                onPress={handleDeleteRoutine}
                accessibilityRole="button"
                accessibilityLabel={t('common.delete')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.errorStrong, paddingHorizontal: showHeaderActionLabels ? spacing.md : spacing.sm, paddingVertical: spacing.sm, borderRadius: borderRadius.full }}
              >
                <Ionicons name="trash-outline" size={16} color={colors.text.onAccent} />
                {showHeaderActionLabels && (
                  <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.bodyMedium, color: colors.text.onAccent }}>{t('common.delete')}</Text>
                )}
              </Pressable>
            </View>
          )
        }
      />
      <ScrollView style={{ flex: 1 }}>
      {/* Routine Info */}
      {isEditing ? (
        <View style={{ backgroundColor: colors.bg.card, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border.primary }}>
          <Input label={t('routine.detail.nameLabel')} value={editName} onChangeText={setEditName} placeholder={t('routine.detail.namePlaceholder')} />
          <Input label={t('routine.detail.descriptionLabel')} value={editDescription} onChangeText={setEditDescription} placeholder={t('routine.detail.descriptionPlaceholder')} multiline />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button title={t('common.save')} variant="primary" onPress={handleSaveEdit} loading={updateRoutine.isPending} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={t('common.cancel')} variant="secondary" onPress={() => setIsEditing(false)} />
            </View>
          </View>
        </View>
      ) : routine.description ? (
        <View style={{ backgroundColor: colors.bg.card, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border.primary }}>
          <Text style={{ color: colors.text.secondary, fontFamily: fonts.body, marginBottom: spacing.sm + spacing.xs }}>{routine.description}</Text>
        </View>
      ) : null}

      {/* Exercises List */}
      <View style={{ backgroundColor: colors.bg.card, padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border.primary }}>
        {/* flexWrap lets the button drop to its own line when it no longer fits
            beside the heading; the heading keeps its size and is never truncated. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: spacing.sm, marginBottom: spacing.sm + spacing.xs }}>
          <Text style={{ fontSize: fontSizes.lg, fontFamily: fonts.bodySemiBold, color: colors.text.primary }}>{t('routine.detail.exercises')}</Text>
          <Button title={t('routine.detail.addExercise')} variant="secondary" compact onPress={() => setShowPicker(true)} />
        </View>

        {dragIndex !== null && (
          <View style={{ backgroundColor: colors.bg.active, borderRadius: borderRadius.sm, padding: spacing.sm + spacing.xs, marginBottom: spacing.sm, borderWidth: borderWidths.thin, borderColor: colors.accent.primary }}>
            <Text style={{ fontSize: fontSizes.sm, color: colors.accent.primary, textAlign: 'center' }}>
              {t('routine.detail.tapToSwap')}
            </Text>
          </View>
        )}

        {routineExercisesWithDetails.length === 0 ? (
          <EmptyState title={t('routine.detail.noExercises')} message={t('routine.detail.noExercisesMessage')} />
        ) : (
          routineExercisesWithDetails.map((re, index) => (
            <Animated.View
              key={re.id}
              layout={LinearTransition.duration(200)}
            >
              <View
                style={{
                  backgroundColor: dragIndex === index ? colors.bg.active : colors.bg.elevated,
                  borderRadius: borderRadius.sm,
                  padding: spacing.sm + spacing.xs,
                  marginBottom: spacing.sm,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.sm,
                  borderWidth: borderWidths.thin,
                  borderColor: dragIndex === index ? colors.accent.primary : 'transparent',
                }}
              >
                <TouchableOpacity
                  onPress={() => handleDragHandleTap(index)}
                  activeOpacity={0.7}
                  hitSlop={8}
                  accessibilityLabel={t('accessibility.common.reorder')}
                  accessibilityRole="button"
                  style={{ gap: spacing.xs, paddingRight: spacing.sm, borderRightWidth: 1, borderRightColor: colors.border.divider }}
                >
                  <View style={{ width: 16, height: 2, backgroundColor: dragIndex === index ? colors.accent.primary : colors.text.muted, borderRadius: borderRadius.xs }} />
                  <View style={{ width: 16, height: 2, backgroundColor: dragIndex === index ? colors.accent.primary : colors.text.muted, borderRadius: borderRadius.xs }} />
                  <View style={{ width: 16, height: 2, backgroundColor: dragIndex === index ? colors.accent.primary : colors.text.muted, borderRadius: borderRadius.xs }} />
                </TouchableOpacity>
                <TouchableOpacity
                      onPress={(e) => {
                        e.stopPropagation();
                        if (re.exercise) router.push(`/exercise/${re.exercise.id}`);
                      }}
                  style={{ flex: 1 }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={{ fontSize: fontSizes.lg, fontFamily: fonts.bodySemiBold, color: colors.text.primary }}>
                    {re.exercise ? getExerciseName(re.exercise.name, i18n.language) : t('routine.detail.unknownExercise')}
                  </Text>
                  <Text style={{ fontSize: fontSizes.md, fontFamily: fonts.body, color: colors.text.secondary, marginTop: spacing.xs }}>
                    {(() => {
                      const entry = re.exercise ? lastWorkout.data?.[re.exercise.id] : undefined;
                      return entry
                        ? `${t('exercises.setCount', { count: entry.sets })}${entry.reps != null ? ` × ${t('exercises.repCount', { count: entry.reps })}` : ''}${entry.weight != null ? ` · ${t('routine.detail.lastSession')}: ${formatWeight(entry.weight, resolveUnit(entry.unit, settingsUnit))}` : ''}`
                        : formatSetsRepsLabel(re.targetSets, re.targetReps, t);
                    })()}
                  </Text>
                  {(() => {
                    const suggestion = progressionSuggestions?.[re.exerciseId];
                    if (suggestion) {
                      return (
                        <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.body, color: colors.text.muted, marginTop: spacing.xs }}>
                          {formatProgressionSuggestion(
                            suggestion,
                            resolveUnit(re.exercise?.unit, settingsUnit),
                            t
                          )}
                        </Text>
                      );
                    }
                    // A rule without any completed working sets yet has nothing to
                    // suggest; say so instead of leaving the row silent.
                    const hasRule = progressionRules?.some((row) => row.exerciseId === re.exerciseId) ?? false;
                    if (!hasRule) return null;
                    return (
                      <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.body, color: colors.text.muted, marginTop: spacing.xs }}>
                        {t('progression.noHistoryHint')}
                      </Text>
                    );
                  })()}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={(e) => { e.stopPropagation(); setProgressionExerciseId(re.exerciseId); }}
                  hitSlop={6}
                  accessibilityLabel={t('progression.action')}
                  accessibilityRole="button"
                  style={{ padding: spacing.sm }}
                >
                  <Ionicons name="trending-up" size={14} color={colors.accent.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={(e) => { e.stopPropagation(); setReplaceIndex(index); setShowPicker(true); }}
                  hitSlop={6}
                  accessibilityLabel={t('accessibility.common.replaceExercise')}
                  accessibilityRole="button"
                  style={{ padding: spacing.sm }}
                >
                  <Ionicons name="repeat" size={14} color={colors.accent.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={(e) => { e.stopPropagation(); handleRemoveExercise(re.id); }}
                  hitSlop={6}
                  accessibilityLabel={t('accessibility.common.removeExercise')}
                  accessibilityRole="button"
                  style={{ padding: spacing.sm }}
                >
                  <Ionicons name="close" size={14} color={colors.error} />
                </TouchableOpacity>
              </View>
            </Animated.View>
          ))
        )}
      </View>
      </ScrollView>

      {/* Start Session Button */}
      <View style={{ padding: spacing.md, paddingBottom: insets.bottom + spacing.md, backgroundColor: colors.bg.card, borderTopWidth: 1, borderTopColor: colors.border.primary }}>
        <Button
          title={t('routine.detail.startSession')}
          variant={isEditing ? 'secondary' : 'primary'}
          onPress={handleStartPress}
          loading={createSession.isPending}
          disabled={routineExercisesWithDetails.length === 0}
        />
      </View>

      <ExercisePicker
        visible={showPicker}
        exercises={allExercises ?? []}
        onSelect={replaceIndex !== null ? handleReplaceExercise : handleAddExercise}
        onMultiSelect={handleMultiAddExercises}
        onClose={() => { setShowPicker(false); setReplaceIndex(null); }}
        mode={replaceIndex === null ? 'multi' : 'single'}
        state={pickerState}
        onStateChange={setPickerState}
      />

      <Modal accessible={true} visible={showStartModal} transparent animationType="fade" onRequestClose={() => setShowStartModal(false)}>
        <View style={{ flex: 1, backgroundColor: colors.overlay.default, justifyContent: 'center', alignItems: 'center', padding: spacing.lg }}>
          {/* The backdrop is a SIBLING of the card, never its ancestor, and the card is a
              plain `View`. A `Pressable` that wraps the card claims the touch responder
              for the whole subtree, so the `ScrollView` inside never sees the drag: the
              gesture is consumed by nobody and Android hands it to the system. Measured
              on the device on 2026-10-03 — the swipe inside this dialog opened the app
              drawer while the list stayed still, with the last 49% of it clipped and
              unreachable (every node below the fourth exercise reported its bottom edge
              pinned to the container's edge). As siblings the card is hit-tested first,
              so a tap that lands on it never reaches the backdrop and the dialog does
              not dismiss itself. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowStartModal(false)}
            accessibilityLabel={t('accessibility.common.close')}
            accessibilityRole="button"
          />
          <View style={{ backgroundColor: colors.bg.card, borderRadius: borderRadius.lg, padding: spacing.lg, width: '100%', maxWidth: 400, maxHeight: MODAL.MAX_HEIGHT, borderWidth: borderWidths.thin, borderColor: colors.border.primary }}>
            <Text style={{ fontSize: fontSizes.lg, fontFamily: fonts.bodySemiBold, color: colors.text.primary, marginBottom: spacing.md }}>{t('routine.detail.startSession')}</Text>
            <Text style={{ fontSize: fontSizes.md, fontFamily: fonts.body, color: colors.text.secondary, marginBottom: spacing.md }}>
              {t('routine.detail.previousSessionMessage')}
            </Text>
            {lastSession && (
              <View
                style={{ backgroundColor: colors.bg.elevated, borderRadius: borderRadius.sm, borderWidth: borderWidths.thin, borderColor: colors.border.primary, padding: spacing.sm + spacing.xs, flexShrink: 1, marginBottom: spacing.md }}
              >
                <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.bodyMedium, color: colors.text.secondary, marginBottom: spacing.xs }}>{t('routine.detail.lastSession')}</Text>
                {/* This cap sizes the body; it is NOT what makes the view scrollable.
                    An earlier revision of this comment claimed the cap alone was the
                    fix, and the device disagreed: with the cap moved here the list still
                    clipped at its container's edge and the drag never arrived. What
                    makes the drag arrive is that the card is no longer inside a
                    `Pressable` (see the comment on the backdrop above). Both are needed:
                    the cap for layout, the sibling backdrop for the gesture. */}
                <ScrollView style={{ flexShrink: 1, maxHeight: MODAL.MAX_BODY_HEIGHT }}>
                  {lastSession.exercises?.map((se) => {
                    const unit = resolveUnit(
                      allExercises?.find((e) => e.id === se.exerciseId)?.unit ?? null,
                      settingsUnit
                    );
                    return (
                    <View key={se.id} style={{ marginBottom: spacing.xs }}>
                      <Text style={{ fontSize: fontSizes.md, color: colors.text.primary, fontFamily: fonts.bodySemiBold }}>{getExerciseName(se.exerciseName ?? '', i18n.language) || se.exerciseName || t('routine.detail.exerciseNumber', { order: se.order })}</Text>
                      {summarizeSets(se.sets ?? []).map((line) => (
                        line.type === 'group' ? (
                          <Text key={`${se.id}-g-${line.setNumber}`} style={{ fontSize: fontSizes.sm, color: colors.accent.primary, fontFamily: fonts.bodyMedium, marginLeft: spacing.sm }}>
                            {line.label} × {line.count}
                          </Text>
                        ) : (
                          <Text key={`${se.id}-s-${line.setNumber}`} style={{ fontSize: fontSizes.sm, color: colors.text.secondary, fontFamily: fonts.body, marginLeft: spacing.sm }}>
                            {t('session.set')} {line.setNumber}: {line.reps ?? '—'} {t('session.reps')} × {line.weight != null ? formatWeight(line.weight, unit) : '—'}
                          </Text>
                        )
                      ))}
                    </View>
                    );
                  })}
                </ScrollView>
              </View>
            )}
            <View style={{ gap: spacing.sm }}>
              <Button title={t('routine.detail.startFresh')} variant="secondary" onPress={() => { setShowStartModal(false); handleStartSession(false); }} />
              <Button title={t('routine.detail.continueLast')} variant="primary" onPress={() => { setShowStartModal(false); handleStartSession(true); }} />
            </View>
          </View>
        </View>
      </Modal>

      {progressionModalExercise && (
        <ProgressionRuleModal
          key={progressionModalExercise.exerciseId}
          visible
          rule={progressionModalRule}
          unit={resolveUnit(progressionModalExercise.exercise?.unit, settingsUnit)}
          saving={setProgressionRule.isPending}
          onClose={() => setProgressionExerciseId(null)}
          onSave={handleSaveProgressionRule}
        />
      )}
    </Screen>
    <ConfirmDialog
      visible={dialog.visible}
      title={dialog.title}
      message={dialog.message}
      confirmLabel={dialog.confirmLabel}
      cancelLabel={dialog.cancelLabel}
      destructive={dialog.destructive}
      onConfirm={dialog.onConfirm}
      onCancel={dialog.onCancel}
    />
    </>
  );
}
