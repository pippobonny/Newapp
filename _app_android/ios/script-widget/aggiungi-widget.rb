# Aggiunge al progetto Xcode il target del widget "Il prossimo evento"
# (2026-11-27). NON si usa a mano: lo lancia il workflow GitHub "App iPhone"
# solo se trova il profilo di firma del widget (segreto IOS_WIDGET_PROFILE) e
# se il widget si compila davvero. Cosi' il progetto nel repo resta quello
# di sempre e, se il widget da' problemi, l'app esce lo stesso senza widget.
#
# Uso: ruby aggiungi-widget.rb <percorso App.xcodeproj>
require 'xcodeproj'

proj_path = ARGV[0] or abort('manca il percorso di App.xcodeproj')
project = Xcodeproj::Project.open(proj_path)

if project.targets.any? { |t| t.name == 'SeevaWidget' }
  puts 'Widget gia presente nel progetto: niente da fare.'
  exit 0
end

app = project.targets.find { |t| t.name == 'App' } or abort('target App non trovato')
marketing = app.build_configurations.map { |c| c.build_settings['MARKETING_VERSION'] }.compact.first || '1.0'

widget = project.new_target(:app_extension, 'SeevaWidget', :ios, '15.0', nil, :swift)

group = project.main_group.find_subpath('SeevaWidget', true)
group.set_source_tree('<group>')
group.set_path('SeevaWidget')
swift_ref = group.new_reference('SeevaWidget.swift')
group.new_reference('Info.plist')
group.new_reference('SeevaWidget.entitlements')
widget.add_file_references([swift_ref])
widget.add_system_frameworks(%w[WidgetKit SwiftUI])

widget.build_configurations.each do |config|
  s = config.build_settings
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'it.seeva.app.widget'
  s['INFOPLIST_FILE'] = 'SeevaWidget/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['CODE_SIGN_ENTITLEMENTS'] = 'SeevaWidget/SeevaWidget.entitlements'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0'
  s['SWIFT_VERSION'] = '5.0'
  s['TARGETED_DEVICE_FAMILY'] = '1'
  s['MARKETING_VERSION'] = marketing
  s['CURRENT_PROJECT_VERSION'] = '1'
  s['SKIP_INSTALL'] = 'YES'
  s['APPLICATION_EXTENSION_API_ONLY'] = 'YES'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  if config.name == 'Release'
    s['CODE_SIGN_STYLE'] = 'Manual'
    s['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
    s['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
    s['DEVELOPMENT_TEAM'] = '$(SEEVA_TEAM_ID)'
    s['PROVISIONING_PROFILE_SPECIFIER'] = '$(SEEVA_WIDGET_PROFILE_NAME)'
  else
    s['CODE_SIGN_STYLE'] = 'Automatic'
  end
end

# L'app si porta dietro il widget (cartella PlugIns dentro seeva.app)
app.add_dependency(widget)
embed = app.new_copy_files_build_phase('Embed Foundation Extensions')
embed.symbol_dst_subfolder_spec = :plug_ins
bf = embed.add_file_reference(widget.product_reference, true)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

project.save
puts 'Widget aggiunto al progetto (target SeevaWidget, it.seeva.app.widget).'
