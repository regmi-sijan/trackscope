#include "PlatesDetector.hh"

#include "G4Box.hh"
#include "G4Colour.hh"
#include "G4LogicalVolume.hh"
#include "G4NistManager.hh"
#include "G4PVPlacement.hh"
#include "G4Polycone.hh"
#include "G4SubtractionSolid.hh"
#include "G4SystemOfUnits.hh"
#include "G4Tubs.hh"
#include "G4VisAttributes.hh"

#include <vector>

G4VPhysicalVolume* PlatesDetector::Construct()
{
  auto nist = G4NistManager::Instance();
  auto air = nist->FindOrBuildMaterial("G4_AIR");
  auto lead = nist->FindOrBuildMaterial("G4_Pb");
  auto aluminium = nist->FindOrBuildMaterial("G4_Al");
  auto nai = nist->FindOrBuildMaterial("G4_SODIUM_IODIDE");
  auto glass = nist->FindOrBuildMaterial("G4_Pyrex_Glass");

  const G4double thickness = fPlateThickness * mm;
  const G4double spacing = 9. * cm;

  // World
  auto worldLV = new G4LogicalVolume(new G4Box("World", 9. * cm, 15. * cm, 20. * cm), air, "World");
  auto world = new G4PVPlacement(nullptr, G4ThreeVector(), worldLV, "World", nullptr, false, 0);

  // Lead collimator: one block, one 5 mm hole per beam
  G4VSolid* block = new G4Box("Block", 3. * cm, 13. * cm, 2.5 * cm);
  auto hole = new G4Tubs("Hole", 0., 2.5 * mm, 3. * cm, 0., 360. * deg);
  for (G4int i = 0; i < kNofLines; ++i) {
    block = new G4SubtractionSolid("Collimator", block, hole, nullptr, G4ThreeVector(0., (i - 1) * spacing, 0.));
  }
  auto collimatorLV = new G4LogicalVolume(block, lead, "Collimator");
  new G4PVPlacement(nullptr, G4ThreeVector(0., 0., -10. * cm), collimatorLV, "Collimator", worldLV, false, 0);

  // Detector: aluminium can > NaI crystal, then a phototube
  auto canLV = new G4LogicalVolume(new G4Tubs("Can", 0., 2.7 * cm, 2.7 * cm, 0., 360. * deg), aluminium, "DetectorCan");
  auto crystalLV = new G4LogicalVolume(new G4Tubs("Crystal", 0., 2.54 * cm, 2.54 * cm, 0., 360. * deg), nai, "NaICrystal");
  new G4PVPlacement(nullptr, G4ThreeVector(0., 0., 1. * mm), crystalLV, "NaICrystal", canLV, false, 0);

  std::vector<G4double> z = {0., 1. * cm, 2.5 * cm, 7. * cm};
  std::vector<G4double> rIn = {2.3 * cm, 2.3 * cm, 1.4 * cm, 1.4 * cm};
  std::vector<G4double> rOut = {2.5 * cm, 2.5 * cm, 1.6 * cm, 1.6 * cm};
  auto tubeLV = new G4LogicalVolume(new G4Polycone("Phototube", 0., 360. * deg, G4int(z.size()), z.data(), rIn.data(), rOut.data()), glass, "Phototube");

  // One plate per beam: lead, copper, aluminium
  const G4String names[kNofLines] = {"Pb", "Cu", "Al"};
  for (G4int i = 0; i < kNofLines; ++i) {
    const G4double y = (1 - i) * spacing;
    auto metal = nist->FindOrBuildMaterial("G4_" + names[i]);
    auto plateLV = new G4LogicalVolume(new G4Box("Plate_" + names[i], 3. * cm, 3. * cm, 0.5 * thickness), metal, "Plate_" + names[i]);
    new G4PVPlacement(nullptr, G4ThreeVector(0., y, 0.), plateLV, "Plate_" + names[i], worldLV, false, i);
    new G4PVPlacement(nullptr, G4ThreeVector(0., y, 9. * cm), canLV, "Detector", worldLV, false, i);
    new G4PVPlacement(nullptr, G4ThreeVector(0., y, 11.8 * cm), tubeLV, "Phototube", worldLV, false, i);
  }

  worldLV->SetVisAttributes(G4VisAttributes::GetInvisible());
  return world;
}
