#ifndef PLATES_DETECTOR_HH
#define PLATES_DETECTOR_HH
#include "G4VUserDetectorConstruction.hh"
#include "globals.hh"
class G4LogicalVolume;

// Three photon beams, each through its own metal plate and into a NaI detector.
class PlatesDetector : public G4VUserDetectorConstruction
{
  public:
    PlatesDetector() = default;
    G4VPhysicalVolume* Construct() override;

  private:
    G4double fPlateThickness = 10.0;  // mm
    static constexpr G4int kNofLines = 3;
};
#endif
