export interface EcosystemIntegrationNote {
  id: 'meteoscope' | 'financeai' | 'driveai';
  appName: string;
  domainFr: string;
  shortNote: string;
  detailNote: string;
}

/**
 * Architectural notes marking future integration points with the user's own app suite
 * (Meteoscope for weather, FinanceAI for trip costs/budget, DriveAI for travel documents & Workspace).
 */
export const ECOSYSTEM_NOTES: Record<EcosystemIntegrationNote['id'], EcosystemIntegrationNote> = {
  meteoscope: {
    id: 'meteoscope',
    appName: 'Meteoscope',
    domainFr: 'Météo',
    shortNote: 'Intégration future : connecter à Meteoscope (votre app météo)',
    detailNote:
      'Note architecture : en version finale, ce module météo et le contexte météo envoyé à l’IA seront branchés directement sur Meteoscope.',
  },
  financeai: {
    id: 'financeai',
    appName: 'FinanceAI',
    domainFr: 'Coûts & budget',
    shortNote: 'Intégration future : connecter à FinanceAI (votre app finances)',
    detailNote:
      'Note architecture : en version finale, le suivi des coûts, budgets $ CAD et dépenses du voyage seront synchronisés avec FinanceAI.',
  },
  driveai: {
    id: 'driveai',
    appName: 'DriveAI',
    domainFr: 'Documents & coffre-fort',
    shortNote: 'Intégration future : connecter à DriveAI (votre app documents)',
    detailNote:
      'Note architecture : en version finale, ce coffre-fort (passeport, billets, réservations) et la synchro Google Workspace seront gérés par DriveAI.',
  },
};
