package com.motoplanet;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MotoPlanetAuthSmokeTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void fullAuthAndWorkshopFlow() throws Exception {
        // 1. Health, public policy pages & public shop overview
        mockMvc.perform(get("/actuator/health")).andExpect(status().isOk());
        mockMvc.perform(get("/privacy")).andExpect(status().isOk());
        mockMvc.perform(get("/delete-account")).andExpect(status().isOk());
        mockMvc.perform(get("/api/public/shop"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.brands").isArray());

        // 2. First registered user automatically bootstraps as ADMIN (shop owner)
        MvcResult ownerRes = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "vigin_owner",
                                  "email": "vigin@motoplanet.test",
                                  "password": "password123",
                                  "displayName": "J. Vigin"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.role").value("ADMIN"))
                .andReturn();
        String ownerToken = objectMapper.readTree(ownerRes.getResponse().getContentAsString()).get("accessToken").asText();

        // 3. Unauthorized outsider email is strictly blocked (403)
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "outsider",
                                  "email": "outsider@random.test",
                                  "password": "password123"
                                }
                                """))
                .andExpect(status().isForbidden());

        // 4. Owner adds an authorized employee email with MECHANIC role
        MvcResult mechRowRes = mockMvc.perform(post("/api/shop/mechanics")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Suresh K.",
                                  "specialty": "Engine & Brakes",
                                  "email": "suresh@motoplanet.test",
                                  "accessRole": "MECHANIC"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("suresh@motoplanet.test"))
                .andExpect(jsonPath("$.accessRole").value("MECHANIC"))
                .andReturn();
        String mechRowId = objectMapper.readTree(mechRowRes.getResponse().getContentAsString()).get("id").asText();

        // 5. Authorized employee signs up and automatically receives MECHANIC role
        MvcResult mechRes = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "suresh_tech",
                                  "email": "suresh@motoplanet.test",
                                  "password": "password123",
                                  "displayName": "Suresh K."
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.role").value("MECHANIC"))
                .andReturn();
        String mechToken = objectMapper.readTree(mechRes.getResponse().getContentAsString()).get("accessToken").asText();

        // 6. RBAC: MECHANIC is blocked from admin-only endpoints (403)
        mockMvc.perform(get("/api/jobs/summary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/catalog/audit")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/catalog/parts")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"brand\":\"KTM\",\"name\":\"Test\",\"category\":\"PART\",\"defaultPrice\":100}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/shop/settings")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gstEnabled\":true}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/shop/mechanics")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Unauthorized\",\"email\":\"u@test.com\"}"))
                .andExpect(status().isForbidden());

        // 7. Reject invalid password & bad staff invite code
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identifier\":\"vigin_owner\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"bad_mech\",\"email\":\"bad@test.com\",\"password\":\"password123\",\"role\":\"MECHANIC\",\"inviteCode\":\"nope\"}"))
                .andExpect(status().isForbidden());

        // 8. Mechanic performs bike intake WITH optional service package, known part & estimatedCost!
        String generalPackageId = "44444444-4444-4444-4444-444444444401";
        String sparkPlugId = "33333333-3333-3333-3333-333333333305";
        MvcResult intakeRes = mockMvc.perform(post("/api/jobs/intake")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "customerName": "Arun Kumar",
                                  "customerPhone": "9876543210",
                                  "make": "KTM",
                                  "model": "Duke 250",
                                  "modelYear": 2023,
                                  "plateNumber": "TN74A24089",
                                  "mileageKm": 12400,
                                  "title": "General service & brake pad noise",
                                  "jobType": "QUICK_SERVICE",
                                  "assignedMechanicLabel": "Suresh K.",
                                  "packageId": "%s",
                                  "estimatedCost": 1800.00,
                                  "initialParts": [
                                    { "partItemId": "%s", "quantity": 1 }
                                  ]
                                }
                                """.formatted(generalPackageId, sparkPlugId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("RECEIVED"))
                .andExpect(jsonPath("$.trackingToken").isNotEmpty())
                .andExpect(jsonPath("$.estimatedCost").value(1800.00))
                .andExpect(jsonPath("$.totalAmount").value(1340.00))
                .andExpect(jsonPath("$.items.length()").value(4))
                .andReturn();
        JsonNode jobJson = objectMapper.readTree(intakeRes.getResponse().getContentAsString());
        String jobId = jobJson.get("id").asText();
        String trackingToken = jobJson.get("trackingToken").asText();

        // 9. Strict RBAC: MECHANIC can alter status, but CANNOT edit items, packages, discount, payment, or delete job!
        mockMvc.perform(patch("/api/jobs/" + jobId + "/status")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"IN_PROGRESS\",\"note\":\"Started oil change\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_PROGRESS"));

        String oilPartId = "33333333-3333-3333-3333-333333333301";
        mockMvc.perform(post("/api/jobs/" + jobId + "/items")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "partItemId": "%s",
                                  "itemType": "PART",
                                  "label": "Motul 7100 10W50 (1.5L)",
                                  "unitPrice": 1550.00,
                                  "quantity": 1,
                                  "updateCatalogRate": false
                                }
                                """.formatted(oilPartId)))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/jobs/" + jobId + "/packages/" + generalPackageId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/jobs/" + jobId + "/discount")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"discountAmount\":100}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/jobs/" + jobId + "/payment")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentStatus\":\"PAID\",\"paymentMethod\":\"UPI\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/jobs/" + jobId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/catalog/models")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"brand\":\"KTM\",\"modelName\":\"Duke 390\"}"))
                .andExpect(status().isForbidden());

        // 10. Repeat plate lookup works
        mockMvc.perform(get("/api/customers/lookup?q=TN74")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.vehicles[0].customerName").value("Arun Kumar"));

        // 11. Owner inline price edit with updateCatalogRate=true updates master catalog & logs audit!
        mockMvc.perform(post("/api/jobs/" + jobId + "/items")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "partItemId": "%s",
                                  "itemType": "PART",
                                  "label": "Motul 7100 10W50 (1.5L)",
                                  "unitPrice": 1550.00,
                                  "quantity": 1,
                                  "updateCatalogRate": true
                                }
                                """.formatted(oilPartId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalAmount").value(2890.00));

        mockMvc.perform(get("/api/catalog/audit")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].oldPrice").value(1450.00))
                .andExpect(jsonPath("$[0].newPrice").value(1550.00))
                .andExpect(jsonPath("$[0].updatedCatalog").value(true));

        // 12. Owner marks PAID via UPI & checks summary + WhatsApp link
        mockMvc.perform(patch("/api/jobs/" + jobId + "/payment")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentStatus\":\"PAID\",\"paymentMethod\":\"UPI\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.paymentStatus").value("PAID"));

        mockMvc.perform(get("/api/jobs/summary?range=DAY")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.inCustody").value(1))
                .andExpect(jsonPath("$.upiCollected").value(2890.00));

        mockMvc.perform(get("/api/jobs/" + jobId + "/whatsapp-link")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.url").isNotEmpty())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("1800")));

        // 13. Public /api/public/track/{token} works WITHOUT JWT, exposes estimatedCost & NO phone number!
        mockMvc.perform(get("/api/public/track/" + trackingToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bikeLabel").value("KTM Duke 250"))
                .andExpect(jsonPath("$.estimatedCost").value(1800.00))
                .andExpect(jsonPath("$.customerPhone").doesNotExist());

        // 14. Removing employee from Profile -> Team cuts off their active session IMMEDIATELY mid-session!
        mockMvc.perform(delete("/api/shop/mechanics/" + mechRowId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/jobs")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + mechToken))
                .andExpect(status().isForbidden());
    }
}
