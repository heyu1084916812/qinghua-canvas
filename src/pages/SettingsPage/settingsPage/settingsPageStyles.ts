import baseStyles from '../SettingsPage.module.css'
import settingsChannelListStyles from '../SettingsChannelList.module.css'
import settingsChannelListDetailsStyles from '../SettingsChannelListDetails.module.css'
import settingsRoutePolicyStyles from '../SettingsRoutePolicy.module.css'
import settingsChannelFormStyles from '../SettingsChannelForm.module.css'
import settingsChannelWorkspaceStyles from '../SettingsChannelWorkspace.module.css'
import settingsModelBindingStyles from '../SettingsModelBinding.module.css'
import settingsGlobalModelManagerStyles from '../SettingsGlobalModelManager.module.css'
import settingsModelMappingStyles from '../SettingsModelMapping.module.css'
import settingsModelCategoryStyles from '../SettingsModelCategory.module.css'
import settingsAppearanceSystemStyles from '../SettingsAppearanceSystem.module.css'
import settingsChannelSurfaceStyles from '../SettingsChannelSurface.module.css'

export const settingsPageStyles = {
  ...baseStyles,
  ...settingsChannelListStyles,
  ...settingsChannelListDetailsStyles,
  ...settingsRoutePolicyStyles,
  ...settingsChannelFormStyles,
  ...settingsChannelWorkspaceStyles,
  ...settingsModelBindingStyles,
  ...settingsGlobalModelManagerStyles,
  ...settingsModelMappingStyles, ...settingsModelCategoryStyles,
  ...settingsAppearanceSystemStyles, ...settingsChannelSurfaceStyles,
  // The facade composes both `.item` rules in CSS order; object spread would otherwise replace the details-row override.
  item: baseStyles.item,
} as Record<string, string>
