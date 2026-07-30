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
  const [state, setState] = useState<DemoState>(() => cloneDemoState(getDemoState()));
  const [hydrated, setHydrated] = useState(!session.isDemo);

  useEffect(() => {
    let active = true;
    if (!session.isDemo) {
      setHydrated(true);
      return () => { active = false; };
    }
    setHydrated(false);
    AsyncStorage.getItem(DEMO_STATE_KEY)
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
  }, [session.isDemo]);

  useEffect(() => subscribeDemoState(setState), []);

  useEffect(() => {
    if (!session.isDemo || !hydrated) return;
    void AsyncStorage.setItem(DEMO_STATE_KEY, JSON.stringify(state)).catch(() => null);
  }, [hydrated, session.isDemo, state]);

  const dispatch = useCallback((action: DemoAction) => {
    if (!session.isDemo) return;
    dispatchDemoAction(action);
  }, [session.isDemo]);

  const setScenario = useCallback((scenario: DemoScenarioKey) => {
    dispatch({ type: 'set_scenario', scenario });
  }, [dispatch]);

  const resetDemoData = useCallback(() => {
    if (!session.isDemo) return;
    resetDemoState();
  }, [session.isDemo]);

  const searchDirectory = useCallback((input: string, maxResults = 25) => (
    searchDemoDirectory(state, input, maxResults)
  ), [state]);

  const activeUser = DEMO_PERSONAS.line_manager;
  const counts = useMemo(() => selectDemoCounts(state, activeUser.employeeId), [activeUser.employeeId, state]);
  const value = useMemo<DemoModeValue>(() => ({
    isDemoMode: session.isDemo,
    hydrated,
    state,
    activeUser,
    counts,
    dispatch,
    setScenario,
    resetDemoData,
    searchDirectory,
  }), [activeUser, counts, dispatch, hydrated, resetDemoData, searchDirectory, session.isDemo, setScenario, state]);

  return <DemoModeContext.Provider value={value}>{children}</DemoModeContext.Provider>;
}

export function useDemoMode() {
  const value = useContext(DemoModeContext);
  if (!value) throw new Error('useDemoMode must be used inside DemoModeProvider.');
  return value;
}
