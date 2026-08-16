import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useAppSession } from '../session/AppSessionContext';
import {
  captureDemoAnchor,
  cloneDemoState,
  createDemoState,
  DEMO_PERSONAS,
  isValidDemoState,
  searchDemoDirectory,
  selectDemoCounts,
  type DemoAction,
  type DemoPersonaKey,
  type DemoScenarioKey,
  type DemoState,
} from './demoRepository';
import {
  dispatchDemoAction,
  getDemoState,
  resetDemoState,
  setDemoState,
  subscribeDemoState,
} from './demoStore';
import { executiveShowcaseDemoStateKey } from '../showcase/executiveShowcaseStorage';

const DEMO_STATE_KEY = 'dutysync:demo:state:v2';

type DemoModeValue = {
  isDemoMode: boolean;
  hydrated: boolean;
  state: DemoState;
  activeUser: (typeof DEMO_PERSONAS)[DemoPersonaKey];
  counts: ReturnType<typeof selectDemoCounts>;
  dispatch: (action: DemoAction) => void;
  setScenario: (scenario: DemoScenarioKey) => void;
  resetDemoData: () => void;
  searchDirectory: (input: string, maxResults?: number) => ReturnType<typeof searchDemoDirectory>;
};

const DemoModeContext = createContext<DemoModeValue | null>(null);

export function DemoModeProvider({ children }: { children: React.ReactNode }) {
  const session = useAppSession();
  const demoActive = session.isDemo || session.isShowcaseActive;
  const storageKey = session.isShowcaseActive && session.showcaseSessionId
    ? executiveShowcaseDemoStateKey(session.showcaseSessionId)
    : DEMO_STATE_KEY;
  const [state, setState] = useState<DemoState>(() => cloneDemoState(getDemoState()));
  const [hydrated, setHydrated] = useState(!demoActive);

  useEffect(() => {
    let active = true;
    if (!demoActive) {
      setHydrated(true);
      return () => { active = false; };
    }
    setHydrated(false);
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (!active) return;
        if (!raw) {
          setDemoState(createDemoState(captureDemoAnchor()));
          return;
        }
        const parsed = JSON.parse(raw);
        setDemoState(isValidDemoState(parsed) ? parsed : createDemoState(captureDemoAnchor()));
      })
      .catch(() => {
        if (active) setDemoState(createDemoState(captureDemoAnchor()));
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => { active = false; };
  }, [demoActive, storageKey]);

  useEffect(() => subscribeDemoState(setState), []);

  useEffect(() => {
    if (!demoActive || !hydrated) return;
    void AsyncStorage.setItem(storageKey, JSON.stringify(state)).catch(() => null);
  }, [demoActive, hydrated, state, storageKey]);

  const dispatch = useCallback((action: DemoAction) => {
    if (!session.isDemo) return;
    dispatchDemoAction(action);
  }, [demoActive, storageKey]);

  const setScenario = useCallback((scenario: DemoScenarioKey) => {
    dispatch({ type: 'set_scenario', scenario });
  }, [dispatch]);

  const resetDemoData = useCallback(() => {
    if (!session.isDemo) return;
    resetDemoState();
  }, [demoActive, storageKey]);

  const searchDirectory = useCallback((input: string, maxResults = 25) => (
    searchDemoDirectory(state, input, maxResults)
  ), [state]);

  const activeUser = DEMO_PERSONAS.line_manager;
  const counts = useMemo(() => selectDemoCounts(state, activeUser.employeeId), [activeUser.employeeId, state]);
  const value = useMemo<DemoModeValue>(() => ({
    isDemoMode: demoActive,
    hydrated,
    state,
    activeUser,
    counts,
    dispatch,
    setScenario,
    resetDemoData,
    searchDirectory,
  }), [activeUser, counts, demoActive, dispatch, hydrated, resetDemoData, searchDirectory, setScenario, state]);

  return <DemoModeContext.Provider value={value}>{children}</DemoModeContext.Provider>;
}

export function useDemoMode() {
  const value = useContext(DemoModeContext);
  if (!value) throw new Error('useDemoMode must be used inside DemoModeProvider.');
  return value;
}
