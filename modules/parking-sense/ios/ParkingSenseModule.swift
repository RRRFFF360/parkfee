import AVFoundation
import CoreMotion
import ExpoModulesCore
import ImageIO
import MapKit
import UIKit
import Vision
#if canImport(FoundationModels)
import FoundationModels
#endif

public class ParkingSenseModule: Module {
  private let manager = CMMotionActivityManager()
  private let queue = OperationQueue()

  public func definition() -> ModuleDefinition {
    Name("ParkingSense")

    // Seconds from UTC for a time zone at a given moment, or nil for an unknown zone.
    Function("utcOffset") { (ms: Double, tz: String) -> Int? in
      TimeZone(identifier: tz)?.secondsFromGMT(for: Date(timeIntervalSince1970: ms / 1000))
    }

    Function("motionStatus") { () -> String in
      guard CMMotionActivityManager.isActivityAvailable() else { return "unavailable" }
      switch CMMotionActivityManager.authorizationStatus() {
      case .authorized: return "granted"
      case .notDetermined: return "undetermined"
      default: return "denied"
      }
    }

    // Motion history kept by iOS, including periods when the app was not running.
    AsyncFunction("queryActivities") { (from: Double, to: Double, promise: Promise) in
      guard CMMotionActivityManager.isActivityAvailable() else {
        promise.resolve([[String: Any]]())
        return
      }
      self.manager.queryActivityStarting(
        from: Date(timeIntervalSince1970: from / 1000),
        to: Date(timeIntervalSince1970: to / 1000),
        to: self.queue
      ) { activities, _ in
        let list = (activities ?? []).map { a -> [String: Any] in
          let value: String
          if a.automotive {
            value = "vehicle"
          } else if a.walking || a.running {
            value = "walking"
          } else if a.stationary {
            value = "still"
          } else {
            value = "unknown"
          }
          return ["t": a.startDate.timeIntervalSince1970 * 1000, "value": value, "confidence": a.confidence.rawValue]
        }
        promise.resolve(list)
      }
    }

    // Whether Apple's on-device language model can be used right now.
    Function("modelStatus") { () -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available:
          return "ready"
        case .unavailable(let reason):
          return "unavailable: \(reason)"
        }
      }
      #endif
      return "unsupported"
    }

    // Asks the on-device model. Nothing is sent over the network and there is no charge.
    AsyncFunction("askModel") { (instructions: String, prompt: String) async throws -> String in
      try await Self.askModel(instructions: instructions, prompt: prompt)
    }

    // Shows the photo itself to the on-device model. It can only pick one of the given choices for each name. Works only on iPhones whose model can see (iOS 27, A19 Pro or newer); others throw.
    AsyncFunction("askAboutPhoto") { (instructions: String, prompt: String, uri: String, names: [String], choices: [[String]]) async throws -> [String: String] in
      try await Self.askAboutPhoto(instructions: instructions, prompt: prompt, uri: uri, names: names, choices: choices)
    }

    // Parking places Apple Maps knows near a point, so nobody has to type where they are.
    AsyncFunction("nearbyParking") { (lat: Double, lng: Double, radius: Double, promise: Promise) in
      DispatchQueue.main.async {
        let request = MKLocalPointsOfInterestRequest(center: CLLocationCoordinate2D(latitude: lat, longitude: lng), radius: radius)
        request.pointOfInterestFilter = MKPointOfInterestFilter(including: [.parking])
        let search = MKLocalSearch(request: request)
        search.start { response, _ in
          let here = CLLocation(latitude: lat, longitude: lng)
          let list = (response?.mapItems ?? []).compactMap { item -> [String: Any]? in
            guard let name = item.name else { return nil }
            let spot = item.placemark.coordinate
            return ["name": name, "distance": here.distance(from: CLLocation(latitude: spot.latitude, longitude: spot.longitude))]
          }
          promise.resolve(list)
        }
      }
    }

    // On-device text recognition at two sizes, so the parser can cross-check them. The photo never leaves the phone.
    AsyncFunction("recognizeText") { (uri: String, promise: Promise) in
      guard let url = URL(string: uri),
        let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailWithTransform: true,
          kCGImageSourceThumbnailMaxPixelSize: 4000
        ] as CFDictionary)
      else {
        promise.reject("ERR_IMAGE", "Could not open the photo")
        return
      }
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let longSide = Double(max(image.width, image.height))
          let first = max(longSide, 1600)
          let sizes = [first, first > 2400 ? first * 0.6 : first * 1.5]
          promise.resolve(try sizes.map { try Self.readLines(image, scale: $0 / longSide) })
        } catch {
          promise.reject("ERR_VISION", error.localizedDescription)
        }
      }
    }

    // The car the phone is playing audio through right now, if any.
    Function("carRoute") { () -> [String: Any]? in
      for output in AVAudioSession.sharedInstance().currentRoute.outputs {
        switch output.portType {
        case .carAudio:
          return ["id": output.uid, "name": output.portName, "carPlay": true]
        case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE:
          return ["id": output.uid, "name": output.portName, "carPlay": false]
        default:
          continue
        }
      }
      return nil
    }
  }

  private static func askModel(instructions: String, prompt: String) async throws -> String {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      let session = LanguageModelSession(instructions: instructions)
      let response = try await session.respond(to: prompt, options: GenerationOptions(temperature: 0))
      return response.content
    }
    #endif
    throw NSError(domain: "ParkFee", code: 1, userInfo: [NSLocalizedDescriptionKey: "On-device model is not available"])
  }

  private static func askAboutPhoto(instructions: String, prompt: String, uri: String, names: [String], choices: [[String]]) async throws -> [String: String] {
    #if canImport(FoundationModels) && compiler(>=6.4)
    if #available(iOS 27.0, *), let url = URL(string: uri),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1600
      ] as CFDictionary) {
      let attachments = [Attachment(image)]
      let input = Prompt {
        prompt
        for attachment in attachments {
          attachment
        }
      }
      let session = LanguageModelSession(instructions: instructions)
      let properties = zip(names, choices).map { name, options in
        DynamicGenerationSchema.Property(name: name, schema: DynamicGenerationSchema(name: "choice_" + name, anyOf: options))
      }
      let schema = try GenerationSchema(root: DynamicGenerationSchema(name: "Sign", properties: properties), dependencies: [])
      let response = try await session.respond(to: input, schema: schema, includeSchemaInPrompt: true, options: GenerationOptions(temperature: 0))
      var answers: [String: String] = [:]
      for name in names {
        answers[name] = try response.content.value(String.self, forProperty: name)
      }
      return answers
    }
    #endif
    throw NSError(domain: "ParkFee", code: 2, userInfo: [NSLocalizedDescriptionKey: "This iPhone's model can't look at photos"])
  }

  private static func readLines(_ image: CGImage, scale: Double) throws -> [[String: Any]] {
    let width = Double(image.width)
    let height = Double(image.height)
    var input = image
    if abs(scale - 1) > 0.01 {
      let size = CGSize(width: (width * scale).rounded(), height: (height * scale).rounded())
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      let scaled = UIGraphicsImageRenderer(size: size, format: format).image { context in
        context.cgContext.interpolationQuality = .high
        UIImage(cgImage: image).draw(in: CGRect(origin: .zero, size: size))
      }
      input = scaled.cgImage ?? image
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US"]
    try VNImageRequestHandler(cgImage: input, options: [:]).perform([request])
    // Vision puts the origin at the bottom left; the parser expects the top left.
    let point = { (p: CGPoint) -> [Double] in [Double(p.x) * width, (1 - Double(p.y)) * height] }
    return (request.results ?? []).compactMap { item -> [String: Any]? in
      guard let best = item.topCandidates(1).first else { return nil }
      return [
        "text": best.string,
        "conf": Double(best.confidence),
        "box": [point(item.topLeft), point(item.topRight), point(item.bottomRight), point(item.bottomLeft)]
      ]
    }
  }
}
