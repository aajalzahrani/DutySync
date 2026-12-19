import type { AppearanceSlots } from './premiumScreenAppearance';

function slots(roles:Partial<Record<keyof AppearanceSlots,string>>):AppearanceSlots {
  return Object.fromEntries(Object.entries(roles).map(([role,names])=>[role,names.trim().split(/\s+/)]));
}
/** Reviewed explicit style roles. Hero/artwork/QR/clinical shift identities and
 * chart series colors are intentionally not inferred from color literals. */
export const premiumScreenSlots:Record<string,AppearanceSlots>={
  'app/HomeScreen.tsx':slots({
    surface:'ownerControlCard educationCardShell miniCard personnelCard loadStatsCard managementTile attentionCard requestListCard summaryCard',
    raised:'ownerControlIcon personnelIcon loadStatsIcon attentionIcon summaryItem',
    text:'ownerControlTitle educationCardSectionTitle educationCardHeadline instrumentTitle instrumentValue miniCode miniLabel personnelTitle loadStatsTitle homeSectionTitle attentionTitle requestTitle summaryValue',
    secondary:'ownerControlSub educationCardDetail instrumentSub instrumentMeta miniSub miniEmpty personnelSub loadStatsSub attentionSub requestSub summaryLabel',
    accent:'ownerControlKicker educationCardManageText homeSectionActionText',
  }),
  'app/LoadStatsScreen.tsx':slots({
    surface:'contextCard chip inputTile stateChip shiftSummary',raised:'sectionHeadingIcon entryHeaderIcon',
    text:'actingAccessGateTitle sectionTitle shiftSummaryText areaName areaStateLabel inactiveDetail stateChipText',
    secondary:'actingAccessGateText chipText lastUpdated entryGuideText progressLabel requiredText',
    input:'input',disabled:'inputInactive',selected:'chipActive',selectedText:'chipTextActive',
    danger:'loadErrorText validationText areaStateLabelUnresolved',dangerSurface:'validationBanner inputTileUnresolved',
    successSurface:'progressPill inputTileNoPatients',success:'progressValue',
  }),
  'app/BookingsScreen.tsx':slots({
    surface:'workspaceCard bookingCard periodBtn searchWrap filterSheet segmentBox detailsSegments detailsSegmentRow stateCard skeletonCard',
    raised:'segmentedTabs searchWrapFlat segmentsPanel selectedEmployeeCard employeeRow typeChip datePickBtn summaryMini filterOption modalCancelBtn detailsCloseBtn',
    text:'portalTitle workspaceTitle searchInput periodBtnValue cardEmployeeName cardPersonalTitle modalTitle employeeName datePickValue summaryPeriod summaryMiniValue detailsHeaderTitle detailsEmployeeName detailsPeriod detailsSegmentType detailsSegmentDate detailsDeadlineValue filterSheetTitle filterOptionText stateTitle',
    secondary:'portalSubtitle segmentedTabText periodBtnLabel resultSummary personalHeadingSub cardEmployeeMeta panelLabel segmentCompactType segmentCompactPeriod deadlinePanelLabel deadlinePeriod personalSummaryLabel modalSub formProgressLabel sectionHeadingSub employeeMeta fieldCaption datePickLabel summaryLabel summaryMiniLabel detailsStatusHint detailsEmployeeMeta detailsSectionLabel detailsDeadlineLabel detailsDeadlinePeriod filterSheetEyebrow stateSub',
    selected:'segmentedTabActive employeeRowOn typeChipOn datePickBtnActive filterOptionActive',selectedText:'segmentedTabTextActive typeChipTextOn filterOptionTextActive',
    accent:'sectionEyebrow clearFilters cardPersonalEyebrow modalEyebrow filterOptionIconActive',divider:'cardDivider personalSummaryDivider',
    infoSurface:'focusBanner',
  }),
  'app/EventsScreen.tsx':slots({
    surface:'workspaceCard customRangeSheet sheet codePickerSheet trainerPickerSheet discardCard',
    raised:'segmentedTabs searchShell reviewSummaryCard dateButton myEventsButton chip typeTile durationStepper shiftCodeSelector codePickerSearch codeTile traineeCoverageRow trainerPickerRow employeeRow',
    text:'createTitle reviewSummaryTitle dateButtonText myEventsButtonText operationalValue eventTitle searchInput summaryValue sheetTitle typeTileText dateWideText inputLabel durationValue shiftCodeSelectorValue discardTitle codePickerTitle codePickerSearchInput codeTileText traineeCoverageTrainee trainerPickerTitle trainerPickerName reviewCoverageTitle reviewCoverageTrainee selectedEmployeeName employeeName',
    secondary:'segmentedTabText createSub reviewSummarySub operationalLabel operationalKey chipText eventSub eventMetaText eventFootText rangeLabel summaryLabel sheetSub stepText fieldMiniLabel optionalLabel durationUnit assignmentLabel shiftCodeSelectorLabel shiftCodeSelectorPlaceholder discardText codePickerSub traineeCoverageSub traineeCoverageLoadingText traineeCoverageDate traineeCoverageTrainer traineeCoverageMeta trainerPickerMeta selectedEmployeeMeta employeeMeta timelineSlotDate',
    selected:'segmentedTabActive chipActive typeTileActive codeTileActive traineeCoverageRowSelected trainerPickerRowActive employeeRowActive',selectedText:'segmentedTabTextActive chipTextActive typeTileTextActive codeTileTextActive',
    input:'input',danger:'fieldErrorText mutationConflictText warningText',dangerSurface:'mutationConflictCard reviewErrors',
    accent:'createKicker reviewSummaryKicker codePickerKicker',
  }),
  'app/RequestsScreen.tsx':slots({
    surface:'workspaceCard swapInboxCard swapActionCard swapJourney filterSheet linkedCommandCanvas linkedCommandLegCard',
    raised:'segmentedTabs searchWrap chip rangeRail compactFact swapReasonPanel swapQuickTile filterChoice filterButton',
    text:'createHeading listTitle cardTitle compactFactValue swapCommandTitle swapReasonTitle swapJourneyTitle swapTimelineTitle swapQuickValue filterSheetTitle filterChoiceText linkedCommandRootName linkedCommandLegName',
    secondary:'segmentedTabText typeTitle swapInboxSub chipText cardSub rangeRailText compactFactLabel notes exchangeLabel exchangeDate swapCommandSub swapMetricLabel swapReasonDetail swapTimelineMeta swapTimelineNote swapTimelineEmpty swapQuickLabel swapCardTimestamp linkedCommandEyebrow linkedCommandDate',
    input:'searchInput',selected:'segmentedTabActive chipActive swapQuickTileActive filterButtonActive filterChoiceActive',selectedText:'segmentedTabTextActive chipTextActive swapQuickValueActive swapQuickLabelActive filterButtonTextActive filterChoiceTextActive',
    accent:'sectionEyebrow detailsButtonText actionText clearFilterText',
  }),
  'app/OperationsDashboardScreen.tsx':slots({
    canvas:'portalScreen staffGridScreen',surface:'actingGateCard sectionCard coverageTile clinicTile onCallChip scheduleStatusCard inlineEmptyState staffSheet staffRow staffGridCard codePickerBox actionSheet trainerCandidateRow trainerConfirmBox dashboardErrorCard',
    raised:'dashboardBackUtility exportCard weekItem sheetClose sheetSummaryPill modalTabs modalTab addStaffBox quickCodeInfoCard codePill actionSheetClose actionIconBox orienteePickerHeader trainerPickerCancel actionButtonCancel',
    text:'actingGateTitle exportTitle sectionTitle cardTitle coverageTotal tileValue tileTitle weekLeadTitle bigNumber weekDate weekMetricValue onCallName scheduleStatusTitle scheduleStatusFactValue inlineEmptyTitle sheetTitle sheetSummaryValue staffName shiftCodeText staffGridName addStaffTitle codePickerTitle codePillText quickConflictTitle loadStatsHeaderTitle loadAreaName loadAreaMetric actionTitle orienteePickerName trainerCandidateName trainerConfirmTitle trainerConfirmValue portalMetricValue dashboardErrorTitle',
    secondary:'actingGateText exportSub sectionSub cardSub coverageTotalLabel tileIdeal tileLabel tileMutedNote weekLegendText weekMetricLabel weekNums onCallDate scheduleStatusBy scheduleStatusFactLabel emptyText inlineEmptyText tapHintText sheetSub sheetSummaryLabel staffMeta staffGridMeta staffGridArea lookupText codeRailHintText quickConflictText quickConflictMeta staffActionHint loadStatsHeaderSub clinicStatusSummaryLabel assignHint actionSub orienteePickerLabel orienteePickerMeta trainerCandidateMeta trainerConfirmLine trainerConfirmLabel trainerConfirmMeta portalMetricLabel dashboardErrorText',
    input:'staffSearchInput addStaffInput',selected:'modalTabActive codePillActive',selectedText:'modalTabTextActive codePillTextActive',
    accent:'exportEyebrow weekEyebrow portalKicker recheckMatchesText',divider:'divider sheetHandle',danger:'actionButtonDangerText',
  }),
  'app/operationsPulse/OperationsPulseContent.tsx':slots({
    surface:'iconButton filterChip mapDay miniKpi loadCard requestTile domainFact shiftDaysPill reliabilityMetric sourceUnavailableIcon inlineSourceError inlineEmpty skeletonCard customDateButton rangeMetric loadPanel capacityPanel groupCapacityPill eventTypePill eventReportRow eventSlotPill peopleFact sourceHealthItem',
    raised:'todayButton rangeSignal miniKpi shiftDaysPill',
    text:'contextTitle filterChipText mapDayText briefTitle briefValue rangeSignalTitle miniKpiLabel waterfallLabel domainTitle domainFactValue clinicLabel sourceUnavailableTitle inlineEmptyTitle loadingTitle errorTitle customDateButtonText planSourceTitle sectionLead loadStatValue groupCapacityValue eventTypeCount eventReportTitle eventSlotText peopleFactValue sourceHealthValue',
    secondary:'contextSub contextUpdatingText contextEyebrow constellationFactLabel trackLabel sectionSubtitle legendText briefKicker briefLabel briefSub rangeSignalHint rangeSignalDate metricBarLabel miniKpiNote compactMetricLabel flowStatLabel eventDriverSub totalImpactLabel domainFactLabel partialNote outlookLabel shiftDaysText reliabilityLabel sourceUnavailableMessage footerMetaText inlineEmptySub loadingSub errorSub customDateLabel planSourceText rangeMetricLabel rangeMetricNote miniKicker loadStatLabel groupCapacityKey eventTypeLabel eventReportMeta peopleFactLabel sourceHealthLabel',
    selected:'filterChipSelected mapDaySelected customDateButtonActive',selectedText:'filterChipTextSelected mapDayTextSelected',
    accent:'todayButtonText eventReportExpandText',danger:'negativeText inlineSourceErrorText',success:'positiveText',
  }),
  'app/AlertsScreen.tsx':slots({
    surface:'alertCard emptyCard skeletonCard errorCard',raised:'segmentedControl infoBanner actionCue',
    text:'sectionTitle alertTitle emptyTitle errorTitle',secondary:'segmentText infoText sectionMeta alertMessage alertTime awarenessText emptyText errorText',
    selected:'segmentButtonActive',selectedText:'segmentTextActive',accent:'sectionEyebrow loadMoreText',
  }),
  'app/ProfileScreen.tsx':slots({
    surface:'supportCard releaseModalCard releaseFacts releaseIdBox',raised:'profileTabs sectionHeadingIcon supportIcon releaseModalClose releaseSupportButton',
    text:'sectionHeadingTitle instrumentTitle gatewayTitle supportTitle releaseModalTitle releaseFactValue releaseIdValue pulseModeTitle',
    secondary:'sectionHeadingSubtitle instrumentSubtitle gatewaySubtitle supportSubtitle releaseModalSubtitle releaseFactLabel releaseIdLabel releaseIdHint pulseModeSubtitle',
    selected:'profileTabActiveLight',selectedText:'profileTabTextActiveLight',danger:'logoutText',
  }),
  'app/components/EmployeeSearchPicker.tsx':slots({
    surface:'trigger sheet closeBtn row',raised:'searchBox',text:'triggerValue title name',
    secondary:'triggerLabel placeholderText sub countText emptyText meta',input:'input',accent:'roleText',
  }),
};

/** Second-wave review of state modifiers that override the base slots above.
 * Hero artwork and paired clinical/shift identities are intentionally excluded. */
const reviewedStateSlots: Record<string, AppearanceSlots> = {
  'app/components/EmployeeSearchPicker.tsx': slots({
    accentSurface: 'triggerIcon rolePill', divider: 'handle', overlay: 'backdrop',
  }),
  'app/RequestsScreen.tsx': slots({
    surface: 'typeTile', raised: 'rowChevron detailsButton exchangeRail swapReasonIcon swapDecisionAudit swapMiniShift swapInboxCardMiniLeft swapInboxOrbit',
    accentSurface: 'createHeadingMark listCountPill swapRejectAction swapLegacyAuditNote swapShapeTagLinked swapDecisionReasonPanel', infoSurface: 'swapShapeTag',
    text: 'swapInboxTitle exchangeName exchangeValue swapDecisionAuditValue filterButtonText swapDecisionReasonText linkedCommandShiftCode',
    secondary: 'swapDecisionAuditLabel filterChoiceTitle swapDecisionReasonNote',
    accent: 'listCountText swapReasonEyebrow swapLegacyAuditText swapShapeTagTextLinked swapDecisionReasonEyebrow linkedCommandDeclineReason',
    successSurface: 'swapCommandPulse swapReasonPanelSuccess swapApproveAction', success: 'swapCommandPulseText',
    violetSurface: 'swapProgressPill swapJourneyCount filterCount activeFilterPill linkedCommandProgress swapInboxCardMiniRight',
    violet: 'swapProgressText swapJourneyEyebrow swapJourneyCountText filterCountText activeFilterPillText filterSheetEyebrow linkedCommandProgressText',
    info: 'swapShapeTagText', divider: 'filterDivider swapTimelineLine linkedCommandStem linkedCommandRail',
  }),
  'app/OperationsDashboardScreen.tsx': slots({
    raised: 'exportChevron progressBg weekTrack inlineEmptyIcon staffEmptyBox staffMiniAvatarExcluded smallCancelBtn openLoadStatsButton clinicStatusSummaryIcon trainerActionButtonChange actionButton trainerCandidateArrow trainerConfirmCancel portalMetricIcon scheduleStatusFactIcon',
    surface: 'staffSearchBox loadStatsHeaderBox loadStatsRow clinicStatusSummaryRail portalHero',
    text: 'smallCancelText openLoadStatsText orienteeBadgeNames trainerActionTextChange actionButtonText portalHeroTitle',
    secondary: 'modalTabText recheckMatchesStatus actionButtonSub actionButtonCancelText portalHeroSubtitle portalHeroFooterText',
    accent: 'staffAvatarText quickConflictKicker',
    successSurface: 'sectionIconSage scheduleStatusMark loadStatsStateSummaryNoPatients loadStatsRowNoPatients matchedOrienteeRow orienteeStatusMatched loadAreaStateNoPatients trainerBadgeSuggested portalMetricSuccess',
    success: 'scheduleStatusEyebrow orienteeStatusMatched loadAreaStateNoPatients trainerBadgeSuggested',
    violetSurface: 'sectionIconPurple supervisorPillBadge loadStatsStateSummaryClosed loadStatsRowClosed trainerCandidateAvatar loadAreaStateClosed',
    violet: 'codePillSupervisorText supervisorPillBadgeText trainerCandidateAvatarText loadAreaStateClosed',
    accentSurface: 'actingGateIcon exportIcon tileIcon onCallIcon staffAvatar staffMiniAvatar quickConflictIcon assignableOrienteeRow portalHeroMark dashboardErrorIcon',
    infoSurface: 'sectionIconBlue orienteeBadgeBox loadAreaStatePill recheckMatchesButton trainerBadgeAvailable portalMetricNavy',
    info: 'orienteeBadgeTitle loadAreaStatePill trainerBadgeAvailable',
    dangerSurface: 'sectionIconCoral coverageBlockPulse quickConflictCard orienteeStatusUnmatched portalMetricCoral',
    danger: 'orienteeStatusUnmatched dashboardErrorEyebrow', warningSurface: 'scheduleStatusFact orienteeStatusUnassigned portalMetricWarm', warning: 'orienteeStatusUnassigned',
    disabled: 'staffGridCardExcluded shiftCodeBadgeExcluded staffGridTextExcluded excludedBadge',
    topDivider: 'portalHeroFooter', dangerAction: 'actionButtonDanger', overlay: 'modalBackdrop actionOverlay',
  }),
  'app/operationsPulse/OperationsPulseContent.tsx': slots({
    accentSurface: 'contextUpdating sectionIcon briefIcon', infoSurface: 'waterfallStart', info: 'waterfallStartValue',
    raised: 'briefMetric sourceRetryButton inlineEmptyIcon eventReportExpandButton',
    text: 'sectionTitle areaIconText loadGroup requestTileValue flowStatValue eventDriverTitle domainHeroValue capacityStatusText sourceRetryText',
    secondary: 'incompleteText waterfallStartLabel loadHours requestTileLabel domainHeroLabel',
    successSurface: 'waterfallEnd planSourceGood', success: 'waterfallEndValue',
    warningSurface: 'sourceWarning planSourceWarn', warning: 'sourceWarningText', dangerSurface: 'errorIcon',
    divider: 'filterDivider rangeSignalBaseline metricBarRail compactMetricRail flowLine totalImpactBar outlookRail reliabilityRail',
    disabled: 'skeletonTitle skeletonLine', topDivider: 'customRangeRow', bottomDivider: 'loadStatRow',
  }),
  'app/BookingsScreen.tsx': slots({
    raised: 'periodBtnIcon personalHeadingIcon periodHeroIcon deadlineIcon personalPeriodSummary closeBtn formProgressRail formProgressNumber sectionHeadingIcon summaryHeroIcon detailsBackBtn detailsDeadlineIcon filterSheetClose filterOptionIcon',
    text: 'focusBannerText periodHeroValue segmentDays deadlineValue personalSummaryValue formProgressLabelActive sectionHeadingTitle segmentHeader modalCancelText detailsSegmentDays',
    secondary: 'periodHeroLabel periodHeroDays emptyText formProgressNumberText segmentEyebrow typeChipText summaryDays detailsDays',
    successSurface: 'deadlinePanel deadlineFormBox', warningSurface: 'detailsDeadlineCard', infoSurface: 'summaryHero',
    selected: 'addSegment stateSecondaryBtn', accent: 'sectionHeadingStep addSegmentText stateSecondaryText', dangerSurface: 'removeSegment',
    bottomDivider: 'segmentCompactRow', divider: 'formProgressLine filterSheetHandle',
    disabled: 'skeletonAvatar skeletonLine skeletonLineSmall skeletonBadge', focusBorder: 'bookingCardFocused',
  }),
  'app/EventsScreen.tsx': slots({
    raised: 'rangePill typeIconWrap typeIconWrapActive reviewSummaryIcon eventIcon mutationConflictIcon closeButton stepDot dateWideButton durationStepButton assignmentIcon assignmentDayPill shiftCodeSelectorIcon discardIcon codePickerClose traineeCoverageHeroIcon traineeCoverageLoading traineeCoverageUseAllAvatar traineeCoverageAvatar trainerPickerHeroAvatar trainerPickerAvatar reviewCoverageIcon',
    surface: 'summaryItem loadMoreButton traineeCoverageRetry traineeCoverageUseAll segmentButton secondaryButton',
    infoSurface: 'autoAreaNote codeTileSupervisor supervisorCodeBadge traineeCoverageProgress bestMatchBadge amendLockedCard amendLockedIcon lockedChip',
    successSurface: 'traineeCoverageProgressDone traineeCoverageAvatarSelected traineeCoverageComplete trainerPickerAvatarActive reviewCoverageCard',
    selected: 'traineeCoverageRowUnavailable',
    text: 'mutationConflictTitle loadMoreText includeCancelledText assignmentCode assignmentDayText codeGroupTitle traineeCoverageTitle traineeCoverageUseAllName traineeCoverageAvatarText trainerPickerAvatarText segmentButtonText amendLockedTitle cardMiniTitle secondaryButtonText actionableScopeTitle',
    secondary: 'assignmentMore codeGroupCount traineeCoverageUseAllLabel reviewCoverageDate amendLockedText reviewNote actionableScopeSub',
    info: 'autoAreaNoteText codeTileSupervisorText supervisorCodeBadgeText traineeCoverageKicker traineeCoverageProgressText traineeCoverageRetryText traineeCoverageUseAllAvatarText trainerPickerHeroAvatarText bestMatchBadgeText amendLockedKicker lockedChipText',
    success: 'traineeCoverageProgressTextDone traineeCoverageAvatarTextSelected traineeCoverageCompleteText trainerPickerAvatarTextActive reviewCoverageKicker reviewCoverageTrainer',
    danger: 'reviewErrorsTitle rejectButtonText', dangerSurface: 'codeGuard rejectButton',
    accent: 'doneButtonText actionNeededText mutationConflictKicker mutationConflictMeta codeGuardText traineeCoverageTrainerPending timelineEarlierChipText',
    accentSurface: 'actionableScope actionableScopeIcon timelineEarlierChip',
    topDivider: 'eventFoot reviewCoverageRow', divider: 'operationalDivider codePickerHandle',
    action: 'discardButton primaryButton', onAction: 'primaryButtonText',
  }),
  'app/HomeScreen.tsx': slots({
    successSurface: 'ownerControlCardOn ownerControlStatusOn', dangerSurface: 'ownerControlStatusOff personnelIconAlert',
    success: 'ownerControlStatusTextOn personnelState', danger: 'ownerControlStatusText',
    raised: 'educationCardManageAction', dangerBorder: 'educationCardShellUrgent personnelCardAlert',
    warningSurface: 'attentionCount', warning: 'attentionCountText', bottomDivider: 'requestRow',
  }),
  'app/LoadStatsScreen.tsx': slots({
    raised: 'actingAccessGateIcon', infoSurface: 'inputTileClosed',
    successAction: 'stateChipActiveSage', focusBorder: 'stateChipActiveNavy stateChipActivePurple',
  }),
  'app/AlertsScreen.tsx': slots({
    infoSurface: 'segmentCount newPill', accent: 'segmentCountText newText',
    action: 'segmentCountActive', onAction: 'segmentCountTextActive',
    raised: 'infoIcon errorIcon retryButton emptyVisual skeletonIcon loadMoreButton',
    danger: 'retryText', selected: 'unreadCard', focusBorder: 'focusedCard', text: 'actionCueText',
    disabled: 'skeletonLine skeletonLineStrong',
  }),
  'app/ProfileScreen.tsx': slots({
    secondary: 'profileTabText', bottomDivider: 'supportRowDivider releaseFactRow',
    dangerSurface: 'logoutButton releaseWarning', danger: 'releaseWarningText',
    successSurface: 'pulseModeIcon',
    raised: 'supportIconCoral releaseModalIcon profileTabsDark', text: 'releaseSupportButtonText',
  }),
};
for (const [file, additions] of Object.entries(reviewedStateSlots)) {
  const merged: Record<string, readonly string[]> = { ...premiumScreenSlots[file] };
  for (const [role, names] of Object.entries(additions)) merged[role] = [...(merged[role] || []), ...names];
  premiumScreenSlots[file] = merged;
}
