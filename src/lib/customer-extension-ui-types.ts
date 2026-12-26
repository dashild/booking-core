export type PanelFieldOption = {
  value: string;
  labelEs: string;
  labelEn: string;
};

export type PanelFieldDefinitionDTO = {
  id: string;
  key: string;
  labelEs: string;
  labelEn: string;
  type: string;
  options: PanelFieldOption[];
  optionsText: string;
  required: boolean;
  visibleToCustomer: boolean;
  active: boolean;
  displayOrder: number;
};

export type PanelConsentDefinitionDTO = {
  id: string;
  slug: string;
  purpose: string;
  version: string;
  titleEs: string;
  titleEn: string;
  bodyEs: string;
  bodyEn: string;
  required: boolean;
  active: boolean;
};

export type PanelSelectedContactDTO = {
  id: string;
  type: string;
  value: string;
  isPrimary: boolean;
  verifiedAt: string | null;
  verificationSource: string | null;
};

export type PanelSelectedCustomerDTO = {
  id: string;
  firstName: string;
  lastName: string;
  active: boolean;
  merged: boolean;
  values: Array<{
    definitionId: string;
    key: string;
    label: string;
    type: string;
    value: string;
    visibleToCustomer: boolean;
  }>;
  consents: Array<{
    id: string;
    slug: string;
    purpose: string;
    title: string;
    version: string;
    granted: boolean;
    source: string;
    acceptedAt: string | null;
    withdrawnAt: string | null;
    definitionActive: boolean;
  }>;
  preferences: {
    locale: string | null;
    channelEmail: boolean;
    channelInApp: boolean;
    remindersEnabled: boolean;
    securityAlerts: boolean;
  };
  contacts: PanelSelectedContactDTO[] | null;
};

export type PanelCustomerExtensionPermissions = {
  viewCustomer: boolean;
  viewContacts: boolean;
  editCustomer: boolean;
  editFieldValues: boolean;
  manageFields: boolean;
  manageConsents: boolean;
  editContacts: boolean;
  manageThirdParty: boolean;
};
