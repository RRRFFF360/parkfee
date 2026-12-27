Pod::Spec.new do |s|
  s.name           = 'ParkingSense'
  s.version        = '0.1.0'
  s.summary        = 'Motion history, car audio route and time zone offsets'
  s.author         = ''
  s.homepage       = 'https://example.com'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'CoreMotion', 'AVFoundation', 'Vision'
  s.source_files   = '**/*.swift'
end
