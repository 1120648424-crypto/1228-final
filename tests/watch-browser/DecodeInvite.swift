// Read the actual rendered QR image. No camera, Photos or network access.
import Foundation
import CoreImage
let detector = CIDetector(ofType:CIDetectorTypeQRCode,context:CIContext(options:[.useSoftwareRenderer:true]),options:[CIDetectorAccuracy:CIDetectorAccuracyHigh])
for path in CommandLine.arguments.dropFirst() {
    guard let data = CIImage(contentsOf:URL(fileURLWithPath:path)),
          let symbol = detector?.features(in:data).first as? CIQRCodeFeature,
          let string = symbol.messageString else {
        FileHandle.standardError.write(Data("Unable to decode the rendered invitation\n".utf8))
        exit(1)
    }
    print(string)
}
