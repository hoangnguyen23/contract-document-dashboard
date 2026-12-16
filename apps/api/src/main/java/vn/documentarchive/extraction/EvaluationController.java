package vn.documentarchive.extraction;

import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;

/** The accuracy page: the latest comparison of AI and rules, starting a new one, stopping it. Administrators only. */
@RestController
@RequestMapping("/api/v1/extraction/evaluations")
class EvaluationController {
    private final ExtractionEvaluation evaluations;

    EvaluationController(ExtractionEvaluation evaluations) {
        this.evaluations = evaluations;
    }

    @GetMapping("/latest")
    ExtractionEvaluation.Latest latest(Actor actor) {
        return evaluations.latest(actor);
    }

    @PostMapping
    ExtractionEvaluation.Evaluation start(Actor actor) {
        return evaluations.start(actor);
    }

    @PostMapping("/{id}/cancel")
    ExtractionEvaluation.Latest cancel(Actor actor, @PathVariable UUID id) {
        evaluations.cancel(actor, id);
        return evaluations.latest(actor);
    }
}
